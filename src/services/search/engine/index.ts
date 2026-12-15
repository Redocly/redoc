import type { Id } from 'flexsearch';

import type { SearchDocument, SearchItemData } from '../types.js';
import type { LowerDocument } from './lowered.js';
import type { Candidate, ParsedQuery } from './types.js';
import type { SchemaFieldGroup } from '../indexer/schema-walker.js';
import type { SchemaReach } from './schema-rows.js';

import { containsQueryWord } from '@redocly/theme/core/utils/search-text-match';
import { SEARCH_LIMIT } from './constants.js';
import { candidateIds, createSearchIndex, toIndexedDocument } from './flexsearch.js';
import { lowerDocument } from './lowered.js';
import { parseQuery } from './query.js';
import { coversInOneValue, otherMessageMatches, resolveMatch } from './match.js';
import { scoreMatch } from './score.js';
import { collapseSharedFields } from './collapse.js';
import { prepareHighlight, resolveDeepLink } from './present.js';
import { SchemaRows } from './schema-rows.js';
import { documentParameters } from '../indexer/index.js';

export class SearchEngine {
  private _index = createSearchIndex();
  private _documents = new Map<string, SearchDocument>();
  private _lowerDocuments = new Map<string, LowerDocument>();
  private _groups: readonly SchemaFieldGroup[] = [];
  private _schemaRows: SchemaRows | undefined;

  /** Adds a shared document: its own rows are indexed, its schema rows are read from `setGroups`. */
  addDocument(document: SearchDocument): void {
    this._documents.set(document.id, document);
    this._lowerDocuments.set(document.id, lowerDocument(document));
    this._index.add(document.id, toIndexedDocument(document));
  }

  /** The schema field groups the documents' `schemaUses` point at. */
  setGroups(groups: readonly SchemaFieldGroup[]): void {
    this._groups = groups;
    this._schemaRows = undefined;
  }

  async search(query: string): Promise<SearchItemData[]> {
    const parsed = parseQuery(query);
    if (!parsed.words.length) return [];

    const ids = await candidateIds(this._index, query);
    this._schemaRows ??= new SchemaRows(this._groups, this._documents.values());
    const reach = this._schemaRows.reach(parsed);
    const ranked = this.rankCandidates(ids, parsed, reach);

    return collapseSharedFields(ranked, parsed, this.lowered)
      .slice(0, SEARCH_LIMIT)
      .map(({ document, match }) => ({
        document: resolveDeepLink(this.lowered(document), document, match, parsed),
        highlight: prepareHighlight(document, query, match),
      }));
  }

  /**
   * A document with schema rows is scored first from the best score of those rows, which is
   * known per schema; it is then matched on a copy that holds only the rows the query mentions,
   * which gives the same match as all its rows. Copies are made in score order, until the first
   * `SEARCH_LIMIT` results can no longer change, and for every schema page.
   */
  private rankCandidates(ids: Set<Id>, query: ParsedQuery, reach: SchemaReach): Candidate[] {
    const confirmed: Candidate[] = [];
    const foldedOnly: Candidate[] = [];
    const pending: { document: SearchDocument; score: number }[] = [];

    for (const id of new Set([...ids, ...reach.scores.keys()])) {
      const document = this._documents.get(id as string);
      if (!document) continue;
      if (!ids.has(id) && !this.holdsEveryWord(document, query, reach)) continue;
      const schemaScore = reach.scores.get(document.id);
      const page = this.lowered(document);
      if (schemaScore === undefined) {
        this.appendCandidates(document, page, query, confirmed, foldedOnly);
        continue;
      }
      const own = resolveMatch(page, document, query);
      const fields = own.fields.includes('parameters') ? own.fields : [...own.fields, 'parameters'];
      const parameterScore = Math.max(own.parameterScore, schemaScore);
      const score = scoreMatch(page, document, { ...own, fields, parameterScore }, query);
      pending.push({ document, score });
    }

    pending.sort((a, b) => b.score - a.score);
    let nextCheck = SEARCH_LIMIT;
    let settled = false;
    for (const [done, { document, score }] of pending.entries()) {
      if (!settled && done >= nextCheck) {
        nextCheck *= 2;
        settled = this.isSettled(confirmed, query, score);
      }
      // A schema page collapses the copies of its fields, so it is matched after the stop too.
      if (settled && !document.isSchemaDefinition) continue;
      const parameters = documentParameters(document, this._groups, {
        row: (row) => reach.rows.has(row),
        enter: (group) => reach.live.has(group),
      });
      const { schemaUses: _, ...rest } = document;
      const partial = { ...rest, parameters };
      this.appendCandidates(partial, lowerDocument(partial), query, confirmed, foldedOnly);
    }

    if (!confirmed.length) {
      for (const [id, document] of this._documents) {
        if (ids.has(id) || reach.scores.has(id)) continue;
        if (!coversInOneValue(this.lowered(document), document, query)) continue;
        this.appendCandidates(document, this.lowered(document), query, confirmed, []);
      }
    }

    const ranked = confirmed.length ? confirmed : foldedOnly;

    // Among equal scores a schema page comes first, as its fewer fields made the index rank it.
    ranked.sort(
      (a, b) =>
        b.score - a.score ||
        Number(!!b.document.isSchemaDefinition) - Number(!!a.document.isSchemaDefinition),
    );
    return ranked;
  }

  /** Each query word is in the document or in a schema row it reaches, as the index requires. */
  private holdsEveryWord(
    document: SearchDocument,
    query: ParsedQuery,
    reach: SchemaReach,
  ): boolean {
    const page = this.lowered(document);
    const own = [page.title, page.text, page.httpMethod, page.httpPath, page.path, page.parameters];
    return query.words.every(
      (word) =>
        reach.byWord.get(word)?.has(document.id) ||
        own.some((value) => containsQueryWord(value, word)),
    );
  }

  /** The first `SEARCH_LIMIT` results all score at least what a document still to match can. */
  private isSettled(confirmed: Candidate[], query: ParsedQuery, score: number): boolean {
    if (confirmed.length < SEARCH_LIMIT) return false;
    const collapsed = collapseSharedFields([...confirmed], query, this.lowered);
    return collapsed.length >= SEARCH_LIMIT && collapsed[SEARCH_LIMIT - 1].score >= score;
  }

  private appendCandidates(
    document: SearchDocument,
    page: LowerDocument,
    query: ParsedQuery,
    confirmed: Candidate[],
    foldedOnly: Candidate[],
  ): void {
    const match = resolveMatch(page, document, query);
    const candidate = { document, match, score: scoreMatch(page, document, match, query) };
    // The index folds repeated letters (`sso` -> `so`), so it also returns documents that
    // never contain the query. They are only worth showing when nothing else matched.
    (match.fields.length ? confirmed : foldedOnly).push(candidate);
    if (!match.fields.length) return;
    // A channel page carries every message's fields; when other messages also match,
    // each gets its own result so the reader can pick the variant they meant.
    for (const hit of otherMessageMatches(page, document, match, query)) {
      const extraMatch = {
        fields: ['parameters'],
        parameter: hit.parameter,
        parameterScore: hit.score,
      };
      confirmed.push({
        document,
        match: extraMatch,
        score: scoreMatch(page, document, extraMatch, query),
      });
    }
  }

  private lowered = (document: SearchDocument): LowerDocument =>
    this._lowerDocuments.get(document.id) ?? lowerDocument(document);
}
