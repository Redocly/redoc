import type { SchemaFieldGroup, SchemaFieldRow } from '../indexer/schema-walker.js';
import type { SearchDocument } from '../types.js';
import type { LowerDocument } from './lowered.js';
import type { ParsedQuery } from './types.js';

import { containsQueryWord } from '@redocly/theme/core/utils/search-text-match';

import { forEachSchemaRow } from '../indexer/schema-walker.js';
import { SEARCH_SCORE } from './constants.js';
import { ParameterField, field, lowerDocument, parametersMentioning } from './lowered.js';
import { matchesWords } from './query.js';
import { scoreFields } from './score.js';
import { lowerText } from './text.js';

type UseReach = { score: number; words: Set<string> };

/** What a query finds in the schema rows of the documents. */
export type SchemaReach = {
  /**
   * The rows whose fields mention a query word, and the first row of a use with rows whose
   * place does. A row whose type alone mentions a word counts only in `byWord`.
   */
  rows: Set<SchemaFieldRow>;
  /** The groups with such a row at or below them. */
  live: Set<number>;
  /** The best score of a schema row of each document that has one. */
  scores: Map<string, number>;
  /** The documents whose reached schema rows or schema places hold each query word. */
  byWord: Map<string, Set<string>>;
};

/** The rows of every schema group, lowered once, with the links from groups up to their parents. */
export class SchemaRows {
  private _groups: readonly SchemaFieldGroup[];
  private _documents: SearchDocument[];
  private _rows: SchemaFieldRow[] = [];
  private _indexOf = new Map<SchemaFieldRow, number>();
  private _groupOf: Uint32Array;
  private _page: LowerDocument;
  private _parents: number[][];
  /** The rows of each lowered type, which the index text held but the row fields do not. */
  private _typeRows = new Map<string, number[]>();

  constructor(groups: readonly SchemaFieldGroup[], documents: Iterable<SearchDocument>) {
    this._groups = groups;
    this._documents = [...documents].filter((document) => document.schemaUses?.length);
    this._parents = groups.map(() => []);
    const groupOf: number[] = [];
    groups.forEach((group, id) => {
      for (const row of group.rows) {
        this._indexOf.set(row, this._rows.length);
        this._rows.push(row);
        groupOf.push(id);
        if (row.type) {
          const type = lowerText(row.type);
          const typed = this._typeRows.get(type);
          if (typed) typed.push(this._rows.length - 1);
          else this._typeRows.set(type, [this._rows.length - 1]);
        }
        if (row.child !== undefined) this._parents[row.child].push(id);
      }
    });
    this._groupOf = Uint32Array.from(groupOf);
    this._page = lowerDocument({
      id: '',
      url: '',
      title: '',
      text: '',
      parameters: this._rows.map((row) => ({ ...row, place: '', mediaType: undefined })),
    });
  }

  reach(query: ParsedQuery): SchemaReach {
    const wordsOf = new Map<number, string[]>();
    const fieldHits = new Set<number>();
    const hold = (index: number, word: string): void => {
      const words = wordsOf.get(index);
      if (!words) wordsOf.set(index, [word]);
      else if (!words.includes(word)) words.push(word);
    };
    for (const word of query.words) {
      for (const index of parametersMentioning(this._page, this._rows.length, {
        text: word,
        words: [word],
      })) {
        fieldHits.add(index);
        hold(index, word);
      }
      for (const [type, typed] of this._typeRows) {
        if (containsQueryWord(type, word)) for (const index of typed) hold(index, word);
      }
    }
    const rows = new Set([...fieldHits].map((index) => this._rows[index]));
    const live = this.groupsAbove([...fieldHits]);
    const wordLive = this.groupsAbove([...wordsOf.keys()]);
    const reached = new Map<number, UseReach>();
    const scores = new Map<string, number>();
    const places = new Map<string, boolean>();
    const byWord = new Map(query.words.map((word) => [word, new Set<string>()]));

    for (const document of this._documents) {
      let score = -1;
      for (const use of document.schemaUses ?? []) {
        if (wordLive.has(use.group)) {
          const found = this.reachOfUse(use.group, query, wordLive, wordsOf, fieldHits, reached);
          score = Math.max(score, found.score);
          for (const word of found.words) byWord.get(word)?.add(document.id);
        }
        let placed = places.get(use.place);
        if (placed === undefined) {
          placed = matchesWords(query, lowerText(use.place));
          places.set(use.place, placed);
        }
        // A row matches on its place alone when nothing else in it does; any row of the use can.
        const first = this._groups[use.group].rows[0];
        if (!placed || !first) continue;
        rows.add(first);
        live.add(use.group);
        score = Math.max(score, SEARCH_SCORE.paramPlace);
        for (const word of query.words) {
          if (containsQueryWord(lowerText(use.place), word)) byWord.get(word)?.add(document.id);
        }
      }
      if (score >= 0) scores.set(document.id, score);
    }
    return { rows, live, scores, byWord };
  }

  /**
   * The best score of a row a use of `group` reaches whose fields hold a query word, and the
   * query words the reached rows hold; the same for every use of the group.
   */
  private reachOfUse(
    group: number,
    query: ParsedQuery,
    live: Set<number>,
    wordsOf: Map<number, string[]>,
    fieldHits: Set<number>,
    reached: Map<number, UseReach>,
  ): UseReach {
    const known = reached.get(group);
    if (known) return known;
    let score = 0;
    const words = new Set<string>();
    forEachSchemaRow(
      this._groups,
      { group },
      (row, path) => {
        const index = this._indexOf.get(row);
        const held = index === undefined ? undefined : wordsOf.get(index);
        if (index === undefined || !held) return;
        for (const word of held) words.add(word);
        if (!fieldHits.has(index)) return;
        const at = (kind: ParameterField): string =>
          kind === ParameterField.Path ? lowerText(path) : field(this._page, index, kind);
        score = Math.max(score, scoreFields(at, '', query));
      },
      (child) => live.has(child),
    );
    const found = { score, words };
    reached.set(group, found);
    return found;
  }

  /** `groups` at the given rows, and every group above them. */
  private groupsAbove(rowIndexes: number[]): Set<number> {
    const groups = new Set<number>();
    const pending: number[] = [];
    for (const index of rowIndexes) {
      const group = this._groupOf[index];
      if (groups.has(group)) continue;
      groups.add(group);
      pending.push(group);
    }
    for (let group = pending.pop(); group !== undefined; group = pending.pop()) {
      for (const parent of this._parents[group]) {
        if (groups.has(parent)) continue;
        groups.add(parent);
        pending.push(parent);
      }
    }
    return groups;
  }
}
