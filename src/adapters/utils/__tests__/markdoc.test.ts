import { describe, it, expect, vi, afterEach } from 'vitest';
import markdoc from '@redocly/markdoc';
import { htmlTags } from '@redocly/markdoc/html';
import type { Node } from '@redocly/markdoc';

import {
  isMarkdocAst,
  isRenderableTree,
  extractSummaryText,
  extractContentUntilFirstHeading,
  extractDescriptionSegments,
  extractFirstParagraphText,
  extractFullText,
  extractMarkdownSections,
  collectMarkdownSections,
  collectMarkdownPlainText,
  sanitizeMarkdownSource,
  resolveMarkdocHeadingDeepSuffix,
  resolveMarkdocHeadingIds,
} from '../markdoc.js';
import { parseMarkdown } from '../parseMarkdown.js';
import { markdocParser } from '../../../components/markdoc/markdocParser.js';
import { buildDeepLinkUrl, makeDeepLink } from '../../../utils/deep-link.js';

vi.mock('../parseMarkdown.js', () => ({ parseMarkdown: vi.fn() }));

afterEach(() => vi.mocked(parseMarkdown).mockReset());

const makeTextNode = (text: string): Node =>
  ({ type: 'inline', attributes: { content: text }, children: [] }) as unknown as Node;

const makeParagraphNode = (text: string): Node =>
  ({ type: 'paragraph', attributes: {}, children: [makeTextNode(text)] }) as unknown as Node;

// Markdoc puts `content` on text nodes only — a parsed heading carries just `level`.
const makeHeadingNode = (text: string, level: number): Node =>
  ({
    type: 'heading',
    attributes: { level },
    children: [makeTextNode(text)],
  }) as unknown as Node;

const makeSchemaDefinitionNode = (
  attributes: Record<string, unknown> = {},
  children: Node[] = [],
): Node =>
  ({
    type: 'tag',
    tag: 'schemaDefinition',
    attributes,
    children,
  }) as unknown as Node;

const makeDocNode = (...children: Node[]): Node =>
  ({ type: 'document', attributes: {}, children }) as unknown as Node;

describe('extractSummaryText', () => {
  it('should have ellipsis when text is 50 chars', () => {
    const longText = 'A'.repeat(50);
    vi.mocked(parseMarkdown).mockReturnValue(makeDocNode(makeParagraphNode(longText)));
    expect(extractSummaryText(longText)).toBe(longText + '…');

    vi.mocked(parseMarkdown).mockReturnValue(makeDocNode(makeParagraphNode('Short text')));
    expect(extractSummaryText('short')).toBe('Short text');
  });

  it('extracts the summary from a plain string without an AST walk', () => {
    vi.mocked(parseMarkdown).mockReturnValue('A plain description.');
    expect(extractSummaryText('A plain description.')).toBe('A plain description.');

    const longText = 'B'.repeat(60);
    vi.mocked(parseMarkdown).mockReturnValue(longText);
    expect(extractSummaryText(longText)).toBe('B'.repeat(50) + '…');
  });
});

describe('extractFullText / collectMarkdownPlainText with string input', () => {
  it('returns the trimmed string as-is', () => {
    expect(extractFullText('  plain description  ')).toBe('plain description');
    expect(collectMarkdownPlainText('  plain description  ')).toBe('plain description');
  });

  it('strips the markup a raw description carries', () => {
    expect(
      extractFullText('Filters using `field:value` pairs.\n\n**Filterable fields:** `name`'),
    ).toBe('Filters using field:value pairs. Filterable fields: name');
    expect(extractFullText('# Title\n\n- see [the docs](https://example.com)')).toBe(
      'Title see the docs',
    );
    expect(collectMarkdownPlainText('<p>Wrapped <b>bold</b></p>')).toBe('Wrapped bold');
  });

  it('leaves snake_case identifiers and angle-bracket placeholders alone', () => {
    expect(extractFullText('Use `redirect_uris` instead of `grant_types` for `id:<value>`')).toBe(
      'Use redirect_uris instead of grant_types for id:<value>',
    );
  });
});

describe('extractFullText with a parsed document', () => {
  const description = [
    'The **gadgets** live in the shelter.',
    '',
    'Snorfle gadgets are the oldest kind.',
    '',
    '- blivet gadgets',
    '- wobbit gadgets',
  ].join('\n');
  const expected =
    'The gadgets live in the shelter. Snorfle gadgets are the oldest kind. blivet gadgets wobbit gadgets';

  it('separates the top-level blocks of a bare document with spaces', () => {
    expect(extractFullText(markdoc.parse(description))).toBe(expected);
  });

  it('separates the top-level blocks of a document inside a list with spaces', () => {
    expect(extractFullText([markdoc.parse(description)])).toBe(expected);
  });

  it('separates the cells of a table row with spaces', () => {
    const table = ['| Name | Kind |', '| --- | --- |', '| blivet | gadget |'].join('\n');
    expect(extractFullText(markdoc.parse(table))).toBe('Name Kind blivet gadget');
  });
});

describe('extractFullText with inline formatting', () => {
  const description = [
    '- Use `blorpId`s and re**flum**ed [docs](/x) in <b>snor</b>kelq.',
    '',
    '<p>Use the <b>zindle</b> API</p>',
  ].join('\n');
  const expected = 'Use blorpIds and reflumed docs in snorkelq. Use the zindle API';

  it('keeps formatted words whole with the compact parser', () => {
    expect(extractFullText(markdocParser(description) as Node[])).toBe(expected);
  });

  it('keeps formatted words whole in a compacted document inside a list', () => {
    const document = markdoc.parse(description, { html: htmlTags() });
    expect(extractFullText([markdoc.compact(document)])).toBe(expected);
  });

  it('keeps formatted words whole in a full parse', () => {
    expect(extractFullText(markdoc.parse(description, { html: htmlTags() }))).toBe(expected);
  });

  it('separates block HTML elements and line breaks with spaces', () => {
    const html = '<div><p>Ends here</p><p>quorvant starts<br>zindle</p></div>';
    expect(extractFullText(markdocParser(html) as Node[])).toBe('Ends here quorvant starts zindle');
  });

  it('turns soft and hard line breaks into spaces', () => {
    const text = 'The window starts\nquorvant and ends  \nzindle.';
    expect(extractFullText(markdocParser(text) as Node[])).toBe(
      'The window starts quorvant and ends zindle.',
    );
    expect(extractFullText([markdoc.parse(text)])).toBe(
      'The window starts quorvant and ends zindle.',
    );
  });
});

describe('extractFullText with a visibility tag', () => {
  it('leaves agents-only content out of the indexed text', () => {
    const description = [
      'Shared description.',
      '',
      '{% visibility for="agents" %}',
      'Agent only instruction.',
      '{% /visibility %}',
      '',
      '{% visibility for="humans" %}',
      'Human only note.',
      '{% /visibility %}',
    ].join('\n');

    const text = extractFullText(markdoc.parse(description));

    expect(text).not.toContain('Agent only instruction.');
    expect(text).toContain('Shared description.');
    expect(text).toContain('Human only note.');
  });
});

describe('extractContentUntilFirstHeading', () => {
  it('returns only the nodes before the first heading when given an array', () => {
    const intro = makeParagraphNode('Intro');
    const heading = makeHeadingNode('Heading', 1);
    const body = makeParagraphNode('Body');
    vi.mocked(parseMarkdown).mockReturnValue([intro, heading, body]);

    const result = extractContentUntilFirstHeading('**bold** intro\n\n# Heading\nBody');
    expect(result).toEqual([intro]);
  });

  it('returns a fully plain string as-is without parsing', () => {
    const result = extractContentUntilFirstHeading('A plain description.');

    expect(result).toBe('A plain description.');
    expect(parseMarkdown).not.toHaveBeenCalled();
  });

  it('keeps a plain intro before the first heading as a string without parsing', () => {
    const result = extractContentUntilFirstHeading('plain intro\n\n# Heading\nBody');

    expect(result).toBe('plain intro');
    expect(parseMarkdown).not.toHaveBeenCalled();
  });

  it('falls back to parsing when the intro before the first heading is not plain', () => {
    const intro = makeParagraphNode('bold intro');
    const heading = makeHeadingNode('Heading', 1);
    vi.mocked(parseMarkdown).mockReturnValue([intro, heading]);

    const result = extractContentUntilFirstHeading('**bold** intro\n\n# Heading');

    expect(result).toEqual([intro]);
    expect(parseMarkdown).toHaveBeenCalledTimes(1);
  });

  it('parses a multi-paragraph intro, so the paragraph break survives', () => {
    const first = makeParagraphNode('first');
    const second = makeParagraphNode('second');
    const heading = makeHeadingNode('Heading', 1);
    vi.mocked(parseMarkdown).mockReturnValue([first, second, heading]);

    const result = extractContentUntilFirstHeading('first\n\nsecond\n\n# Heading');

    expect(result).toEqual([first, second]);
    expect(parseMarkdown).toHaveBeenCalledTimes(1);
  });

  // A pre-parsed or parser-cached document is shared: section extraction reads it next.
  it('slices a document node without mutating it', () => {
    const intro = makeParagraphNode('Intro');
    const heading = makeHeadingNode('Heading', 2);
    const body = makeParagraphNode('Body');
    const doc = makeDocNode(intro, heading, body);
    vi.mocked(parseMarkdown).mockReturnValue(doc);

    const result = extractContentUntilFirstHeading(doc);

    expect(result).toEqual([intro]);
    expect(doc.children).toEqual([intro, heading, body]);
  });
});

describe('extractDescriptionSegments', () => {
  it('preserves the original order of inline nodes and schemaDefinition tags', () => {
    const intro = makeParagraphNode('Intro');
    const schema = makeSchemaDefinitionNode({ id: 'Pet' });
    const outro = makeParagraphNode('Outro');
    const list = makeParagraphNode('- item 1');
    vi.mocked(parseMarkdown).mockReturnValue([intro, schema, outro, list]);

    expect(extractDescriptionSegments('...')).toEqual([
      { kind: 'markdoc', node: { nodeType: 'markdoc', content: [intro] } },
      { kind: 'schemaDefinition', node: { nodeType: 'markdoc', content: [schema] } },
      { kind: 'markdoc', node: { nodeType: 'markdoc', content: [outro, list] } },
    ]);
  });

  it('returns a single markdoc segment when there is no schemaDefinition tag', () => {
    const intro = makeParagraphNode('Intro');
    const heading = makeHeadingNode('Heading', 2);
    vi.mocked(parseMarkdown).mockReturnValue([intro, heading]);

    expect(extractDescriptionSegments('...')).toEqual([
      { kind: 'markdoc', node: { nodeType: 'markdoc', content: [intro, heading] } },
    ]);
  });

  it('with sliceAtFirstHeading: drops content from the first heading onward', () => {
    const intro = makeParagraphNode('Intro');
    const schemaBefore = makeSchemaDefinitionNode({ id: 'Pet' });
    const heading = makeHeadingNode('Sub-section', 2);
    const schemaAfter = makeSchemaDefinitionNode({ id: 'Error' });
    const body = makeParagraphNode('Body');
    vi.mocked(parseMarkdown).mockReturnValue([intro, schemaBefore, heading, schemaAfter, body]);

    expect(
      extractDescriptionSegments('{% schemaDefinition /%} intro\n\n## Sub-section', undefined, {
        sliceAtFirstHeading: true,
      }),
    ).toEqual([
      { kind: 'markdoc', node: { nodeType: 'markdoc', content: [intro] } },
      { kind: 'schemaDefinition', node: { nodeType: 'markdoc', content: [schemaBefore] } },
    ]);
  });

  it('returns a plain string as a single markdoc segment with string content', () => {
    vi.mocked(parseMarkdown).mockReturnValue('A plain description.');

    expect(extractDescriptionSegments('A plain description.')).toEqual([
      { kind: 'markdoc', node: { nodeType: 'markdoc', content: 'A plain description.' } },
    ]);
  });

  it('with sliceAtFirstHeading: keeps a plain intro as a string segment without parsing', () => {
    const result = extractDescriptionSegments('plain intro\n\n# Section One\ntext', undefined, {
      sliceAtFirstHeading: true,
    });

    expect(result).toEqual([
      { kind: 'markdoc', node: { nodeType: 'markdoc', content: 'plain intro' } },
    ]);
    expect(parseMarkdown).not.toHaveBeenCalled();
  });

  it('with sliceAtFirstHeading: parses when the intro before the heading is not plain', () => {
    const intro = makeParagraphNode('Intro');
    const heading = makeHeadingNode('Section', 1);
    vi.mocked(parseMarkdown).mockReturnValue([intro, heading]);

    const result = extractDescriptionSegments('*emphasized* intro\n\n# Section', undefined, {
      sliceAtFirstHeading: true,
    });

    expect(result).toEqual([{ kind: 'markdoc', node: { nodeType: 'markdoc', content: [intro] } }]);
    expect(parseMarkdown).toHaveBeenCalledTimes(1);
  });
});

describe('extractFirstParagraphText', () => {
  it('extracts text from the first paragraph, ignoring subsequent nodes', () => {
    const nodes = [makeParagraphNode('Hello world'), makeHeadingNode('Heading', 1)];
    expect(extractFirstParagraphText(nodes)).toBe('Hello world');
  });

  it('respects maxLength and truncates accordingly', () => {
    const nodes = [makeParagraphNode('Hello world this is a long text')];
    expect(extractFirstParagraphText(nodes, 5)).toBe('Hello');
  });
  it('skips leading agents-only content, which the page does not show', () => {
    const ast = markdoc.parse(
      [
        '{% visibility for="agents" %}',
        'Call the orders endpoint.',
        '{% /visibility %}',
        '',
        'Creates an order.',
      ].join('\n'),
    );

    vi.mocked(parseMarkdown).mockReturnValue(ast);

    expect(extractFirstParagraphText(ast)).toBe('Creates an order.');
    expect(extractSummaryText(ast)).toBe('Creates an order.');
  });

  it('takes leading humans-only content, which the page shows', () => {
    const ast = markdoc.parse(
      [
        '{% visibility for="humans" %}',
        'Open the Orders page.',
        '{% /visibility %}',
        '',
        'Creates an order.',
      ].join('\n'),
    );

    expect(extractFirstParagraphText(ast)).toBe('Open the Orders page.');
  });
});

describe('extractMarkdownSections', () => {
  it('extracts top-level headings as sections', () => {
    vi.mocked(parseMarkdown).mockReturnValue([
      makeHeadingNode('Section One', 1),
      makeHeadingNode('Section Two', 1),
    ]);
    const result = extractMarkdownSections('...');
    expect(result).toHaveLength(2);
    expect(result[0].name).toBe('Section One');
    expect(result[1].name).toBe('Section Two');
  });

  it('nests sub-headings under their parent heading', () => {
    vi.mocked(parseMarkdown).mockReturnValue([
      makeHeadingNode('Main', 1),
      makeHeadingNode('Sub', 2),
    ]);
    const result = extractMarkdownSections('...');
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('Main');
    expect(result[0].items[0].name).toBe('Sub');
  });

  it('keeps the slug of a heading with a line break', () => {
    vi.mocked(parseMarkdown).mockReturnValue(markdocParser('# foo<br>bar'));
    const [section] = extractMarkdownSections('...');
    expect(section?.id).toBe('section/foobar');
  });

  it('uses operationId as prefix in section ids', () => {
    vi.mocked(parseMarkdown).mockReturnValue([makeHeadingNode('Section', 1)]);
    const result = extractMarkdownSections('...', undefined, 'parent-id');
    expect(result[0].id).toContain('parent-id');
  });

  it('prefixes nested heading id with the parent heading id', () => {
    vi.mocked(parseMarkdown).mockReturnValue([
      makeHeadingNode('OpenAPI Specification', 1),
      makeHeadingNode('Subheader 1', 2),
    ]);

    const result = extractMarkdownSections('...');

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('section/openapi-specification');
    expect(result[0].items[0].id).toBe('section/openapi-specification/subheader-1');
  });

  it('prefixes deeper nested headings (level 3 and 4) with the top-level parent id', () => {
    vi.mocked(parseMarkdown).mockReturnValue([
      makeHeadingNode('OpenAPI Specification', 1),
      makeHeadingNode('Subheader 1', 2),
      makeHeadingNode('Subheader 2', 2),
      makeHeadingNode('Subheader 3', 3),
      makeHeadingNode('Subheader 4', 4),
    ]);

    const result = extractMarkdownSections('...');

    expect(result).toHaveLength(1);
    expect(result[0].items.map((item) => item.id)).toEqual([
      'section/openapi-specification/subheader-1',
      'section/openapi-specification/subheader-2',
      'section/openapi-specification/subheader-3',
      'section/openapi-specification/subheader-4',
    ]);
  });

  it('updates the AST node id of nested headings to the full hierarchical id', () => {
    const top = makeHeadingNode('OpenAPI Specification', 1);
    const nested = makeHeadingNode('Subheader 1', 2);
    vi.mocked(parseMarkdown).mockReturnValue([top, nested]);

    extractMarkdownSections('...');

    expect(top.attributes?.id).toBe('section/openapi-specification');
    expect(nested.attributes?.id).toBe('section/openapi-specification/subheader-1');
  });

  it('combines operationId, top-level section, and nested heading slug into the nested id', () => {
    vi.mocked(parseMarkdown).mockReturnValue([
      makeHeadingNode('OpenAPI Specification', 1),
      makeHeadingNode('Subheader 1', 2),
    ]);

    const result = extractMarkdownSections('...', undefined, 'overview');

    expect(result[0].id).toBe('overview/section/openapi-specification');
    expect(result[0].items[0].id).toBe('overview/section/openapi-specification/subheader-1');
  });

  it('omits the section/ prefix in tag context but still nests by parent id', () => {
    vi.mocked(parseMarkdown).mockReturnValue([
      makeHeadingNode('Custom section 1', 1),
      makeHeadingNode('Subheader', 2),
    ]);

    const result = extractMarkdownSections('...', undefined, 'customer', true);

    expect(result[0].id).toBe('customer/custom-section-1');
    expect(result[0].items[0].id).toBe('customer/custom-section-1/subheader');
  });

  it('falls back to the operationId base when a sub-heading appears before any top-level heading', () => {
    vi.mocked(parseMarkdown).mockReturnValue([makeHeadingNode('Header2', 2)]);

    const result = extractMarkdownSections('...', undefined, 'notifications');

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('notifications/section/header2');
  });

  it('returns no sections for a plain string (it cannot contain headings)', () => {
    vi.mocked(parseMarkdown).mockReturnValue('A plain description.');

    expect(extractMarkdownSections('A plain description.')).toEqual([]);
  });

  it('names and slugs a heading from all of its inline text, not just the first text node', () => {
    vi.mocked(parseMarkdown).mockReturnValue(
      markdocParser(
        '# Header 1\n\n## Header 1.1 with **bold**\n\n## Header 1.2 with _italic_\n\n## **Bold** then `code`\n',
      ),
    );

    const result = extractMarkdownSections('...');

    expect(result[0].items.map(({ id, name }) => ({ id, name }))).toEqual([
      { id: 'section/header-1/header-1.1-with-bold', name: 'Header 1.1 with bold' },
      { id: 'section/header-1/header-1.2-with-italic', name: 'Header 1.2 with italic' },
      { id: 'section/header-1/bold-then-code', name: 'Bold then code' },
    ]);
  });

  it('keeps the old first-text-node id as previousId only for headings whose id changed', () => {
    vi.mocked(parseMarkdown).mockReturnValue(
      markdocParser(
        '# Intro **now**\n\n## Child\n\n# Plain\n\n## Header with **bold**\n\n## Same\n',
      ),
    );

    const [intro, plain] = extractMarkdownSections('...');
    const headings = [intro, ...intro.items, plain, ...plain.items];

    expect(headings.map(({ id, previousId }) => ({ id, previousId }))).toEqual([
      { id: 'section/intro-now', previousId: 'section/intro' },
      { id: 'section/intro-now/child', previousId: 'section/intro/child' },
      { id: 'section/plain', previousId: undefined },
      { id: 'section/plain/header-with-bold', previousId: 'section/plain/header-with' },
      { id: 'section/plain/same', previousId: undefined },
    ]);
  });

  it('drops a previousId that another heading in the document has as its current id', () => {
    vi.mocked(parseMarkdown).mockReturnValue(
      markdocParser('# Top\n\n## ![logo](x) Branding\n\n## Item **one**\n\n## Item\n'),
    );

    const [top] = extractMarkdownSections('...');

    expect(top.items.map(({ id, previousId }) => ({ id, previousId }))).toEqual([
      { id: 'section/top/branding', previousId: undefined },
      { id: 'section/top/item-one', previousId: undefined },
      { id: 'section/top/item', previousId: undefined },
    ]);
  });

  it('keeps a previousId shared by several headings on the first of them only', () => {
    vi.mocked(parseMarkdown).mockReturnValue(
      markdocParser('# Top\n\n## Same **a**\n\n## Same **b**\n\n## Same _c_\n'),
    );

    const [top] = extractMarkdownSections('...');

    expect(top.items.map(({ id, previousId }) => ({ id, previousId }))).toEqual([
      { id: 'section/top/same-a', previousId: 'section/top/same' },
      { id: 'section/top/same-b', previousId: undefined },
      { id: 'section/top/same-c', previousId: undefined },
    ]);
  });

  it('drops trailing colons from section ids while keeping interior colons and the old id as previousId', () => {
    vi.mocked(parseMarkdown).mockReturnValue(
      markdocParser('# Step 1: Overview:\n\n## Notes::\n\n## Plain\n'),
    );

    const [first] = extractMarkdownSections('...');
    const [second] = extractMarkdownSections('...');
    const headings = [second, ...second.items];

    expect(first.id).toBe('section/step-1:-overview');
    expect(headings.map(({ id, previousId }) => ({ id, previousId }))).toEqual([
      { id: 'section/step-1:-overview', previousId: 'section/step-1:-overview:' },
      { id: 'section/step-1:-overview/notes', previousId: 'section/step-1:-overview:/notes::' },
      { id: 'section/step-1:-overview/plain', previousId: 'section/step-1:-overview:/plain' },
    ]);
  });
});

describe('extractMarkdownSections with headings that slug alike', () => {
  const sectionIds = (source: string): string[] => {
    vi.mocked(parseMarkdown).mockReturnValue(markdocParser(source));
    return extractMarkdownSections(source).flatMap((section) => [
      section.id,
      ...section.items.map((child) => child.id),
    ]);
  };

  it.each([
    ['Japanese headings', '# (あ)\n\n# (い)', ['section/(あ)', 'section/(い)']],
    ['repeated Japanese headings', '# (あ)\n\n# (あ)', ['section/(あ)', 'section/(あ)-1']],
    [
      'duplicate sections with repeated subsections',
      '# A\n\n# A\n\n## B\n\n## B\n\n## B 1',
      ['section/a', 'section/a-1', 'section/a-1/b', 'section/a-1/b-2', 'section/a-1/b-1'],
    ],
    [
      'a subsection before the first section',
      '## A\n\n# A\n\n# A\n\n## B\n\n## B\n\n## B 1',
      ['section/a', 'section/a-1', 'section/a-2', 'section/a-2/b', 'section/a-2/b-2', 'section/a-2/b-1'],
    ],
    [
      'repeated headings',
      '# Same\n\n# Same\n\n# Same',
      ['section/same', 'section/same-1', 'section/same-2'],
    ],
    [
      'a suffix another heading has by itself',
      '# Same\n\n# Same\n\n# Same 1',
      ['section/same', 'section/same-2', 'section/same-1'],
    ],
    [
      'repeated subsections and parents',
      '# A\n\n## B\n\n## B\n\n# A\n\n## B',
      ['section/a', 'section/a/b', 'section/a/b-1', 'section/a-1', 'section/a-1/b'],
    ],
    [
      'authored ids',
      '# One {% #same %}\n\n# Two {% #same %}',
      ['same', 'same'],
    ],
  ])('gives %s separate anchors unless authored', (_case, source, expected) => {
    expect(sectionIds(source)).toEqual(expected);
  });

  it.each([
    ['(あ)', '(あ)'],
    ['(い)', '(い)'],
    ['用戶 (說明)', '用戶-(說明)'],
    ['한국어 (테스트)', '한국어-(테스트)'],
    ['हिन्दी API', 'हिन्दी-api'],
    ['ユーザー API', 'ユーザー-api'],
    ['Користувачі', 'koristuvachi'],
    ['Café', 'cafe'],
    ['🚀 Launch', 'launch'],
  ])('slugs the heading %s to %s', (heading, slug) => {
    expect(sectionIds(`# ${heading}`)).toEqual([`section/${slug}`]);
  });

  it('keeps the anchors when sections are built again over the same nodes', () => {
    vi.mocked(parseMarkdown).mockReturnValue(markdocParser('# Same\n\n# Same'));

    extractMarkdownSections('...');
    const sections = extractMarkdownSections('...');

    expect(sections.map((section) => section.id)).toEqual(['section/same', 'section/same-1']);
  });
});

describe('collectMarkdownSections', () => {
  it('links sections under the base path and keeps their section ids relative to it', () => {
    vi.mocked(parseMarkdown).mockReturnValue([
      makeHeadingNode('Errors', 1),
      makeParagraphNode('Error format.'),
      makeHeadingNode('Rate limits', 2),
      makeParagraphNode('Request quotas.'),
      ...(markdocParser('# Limits **v2**\n\n## Quotas\n') as Node[]),
    ]);

    const { sectionItems, sectionChildren } = collectMarkdownSections('...', '/docs/pets', {
      markdownParser: () => undefined,
    });

    expect(sectionItems).toMatchObject([
      {
        link: '/docs/pets/section/errors',
        items: [{ link: '/docs/pets/section/errors/rate-limits' }],
      },
      {
        link: '/docs/pets/section/limits-v2',
        previousRouteSlug: '/docs/pets/section/limits',
        items: [
          {
            link: '/docs/pets/section/limits-v2/quotas',
            previousRouteSlug: '/docs/pets/section/limits/quotas',
          },
        ],
      },
    ]);
    expect(sectionChildren).toMatchObject([
      { sectionId: '/section/errors' },
      {
        sectionId: '/section/errors/rate-limits',
        children: [{ sectionId: '/section/errors/rate-limits' }],
      },
      { sectionId: '/section/limits-v2' },
      { sectionId: '/section/limits-v2/quotas' },
    ]);
  });
});

describe('resolveMarkdocHeadingDeepSuffix', () => {
  it('strips section/ for operation descriptions', () => {
    expect(resolveMarkdocHeadingDeepSuffix('section/Main-data', 'issueinvoice', undefined)).toBe(
      'main-data',
    );
  });

  it('uses empty suffix when heading path equals page operationId ', () => {
    const pageId = 'playground-markdoc/3.-request-schema-+-matching';
    expect(
      resolveMarkdocHeadingDeepSuffix(
        'Playground-markdoc/3.-Request-schema-+-matching',
        pageId,
        undefined,
      ),
    ).toBe('');
  });

  it('deduplicates when page route id differs only by case from resolved heading path', () => {
    expect(resolveMarkdocHeadingDeepSuffix('myop/section', 'MYOP/section', undefined)).toBe('');
  });

  it('prepends deepLinkSuffix when set', () => {
    expect(resolveMarkdocHeadingDeepSuffix('section/body', 'getpet', 'request')).toBe(
      'request/body',
    );
  });

  it('keeps non-section ids as suffix when they differ from operationId', () => {
    expect(resolveMarkdocHeadingDeepSuffix('nested/subheading', 'opid', undefined)).toBe(
      'nested/subheading',
    );
  });
});

describe('buildDeepLinkUrl with resolved suffix', () => {
  it('produces single hash tail for tag subsection page when suffix is empty', () => {
    const op = 'playground-markdoc/3.-request-schema-+-matching';
    const url = buildDeepLinkUrl(
      '/docs',
      op,
      resolveMarkdocHeadingDeepSuffix(`${op}`, op, undefined),
    );
    expect(url).toBe(`/docs${makeDeepLink(op, '')}`);
  });

  it('produces op/suffix hash for operation + section heading', () => {
    const op = 'issueinvoice';
    const suffix = resolveMarkdocHeadingDeepSuffix('section/Main-data', op, undefined);
    const url = buildDeepLinkUrl('/docs', op, suffix);
    expect(url).toBe(`/docs${makeDeepLink(op, 'main-data')}`);
  });
});

describe('resolveMarkdocHeadingIds', () => {
  it('sets id and deepLinkHash from resolved deep suffix', () => {
    const heading = {
      type: 'heading',
      attributes: { level: 2, id: 'section/my-heading' },
      children: [],
    } as unknown as Node;

    resolveMarkdocHeadingIds([heading], 'get-pet', 'request');

    expect(heading.attributes.id).toBe('get-pet/request/my-heading');
    expect(heading.attributes.deepLinkHash).toBe('/get-pet#get-pet/request/my-heading');
  });

  it('generates section slug when heading has no id', () => {
    const heading = makeHeadingNode('My Heading:', 2);

    resolveMarkdocHeadingIds([heading], 'get-pet');

    expect(heading.attributes.id).toBe('get-pet/my-heading');
    expect(heading.attributes.deepLinkHash).toBe('/get-pet#get-pet/my-heading');
  });

  it('suffixes repeated headings and keeps them on a second run', () => {
    const headings = ['Example', 'Example'].map((name) => makeHeadingNode(name, 3));

    resolveMarkdocHeadingIds(headings, 'get-pet', 'request');
    resolveMarkdocHeadingIds(headings, 'get-pet', 'request');

    expect(headings.map(({ attributes }) => attributes.deepLinkHash)).toEqual([
      '/get-pet#get-pet/request/example',
      '/get-pet#get-pet/request/example-1',
    ]);
  });

  it('walks nested children', () => {
    const heading = makeHeadingNode('Details', 3);
    const doc = makeDocNode(heading);

    resolveMarkdocHeadingIds(doc, 'get-pet', 'request');

    expect(heading.attributes.id).toBe('get-pet/request/details');
    expect(heading.attributes.deepLinkHash).toBe('/get-pet#get-pet/request/details');
  });

  it('skips non-heading nodes', () => {
    const paragraph = makeParagraphNode('Just text');

    resolveMarkdocHeadingIds([paragraph], 'get-pet', 'request');

    expect(paragraph.attributes?.deepLinkHash).toBeUndefined();
  });

  it('is a no-op for a plain string description', () => {
    expect(() => resolveMarkdocHeadingIds('A plain description.', 'get-pet')).not.toThrow();
  });
});

describe('re-stamping an already-stamped AST', () => {
  it('resolves to the same ids on a repeated run over the same nodes', () => {
    const tagHeading = makeHeadingNode('Guides', 2);
    const [formattedHeading] = markdocParser('## Header with **bold**\n') as Node[];
    vi.mocked(parseMarkdown).mockReturnValue([tagHeading, formattedHeading]);

    extractMarkdownSections('...', undefined, 'users', true);
    const second = extractMarkdownSections('...', undefined, 'users', true);

    expect(second.map(({ id, previousId }) => ({ id, previousId }))).toEqual([
      { id: 'users/guides', previousId: undefined },
      { id: 'users/header-with-bold', previousId: 'users/header-with' },
    ]);
    expect(tagHeading.attributes.id).toBe('users/guides');

    const opHeading = makeHeadingNode('Details', 3);

    resolveMarkdocHeadingIds([opHeading], 'get-pet', 'request');
    resolveMarkdocHeadingIds([opHeading], 'get-pet', 'request');

    expect(opHeading.attributes.id).toBe('get-pet/request/details');
    expect(opHeading.attributes.deepLinkHash).toBe('/get-pet#get-pet/request/details');
  });

  it('does not repeat the section suffix when the heading slug is the operation id', () => {
    const heading = makeHeadingNode('Details', 2);

    resolveMarkdocHeadingIds([heading], 'details', 'request');
    resolveMarkdocHeadingIds([heading], 'details', 'request');

    expect(heading.attributes.id).toBe('details/request');
    expect(heading.attributes.deepLinkHash).toBe('/details#details/request');
  });

  it('keeps the old id of a heading whose custom id equals its slug on a repeated run', () => {
    vi.mocked(parseMarkdown).mockReturnValue(
      markdocParser(
        '# Intro **now**\n\n## Install with **npm** {% #install-with-npm %}\n\n# Plain\n\n## Install with **npm** {% #install-with-npm %}\n',
      ),
    );

    extractMarkdownSections('...');
    const [intro, plain] = extractMarkdownSections('...');
    const headings = [intro, ...intro.items, plain, ...plain.items];

    expect(headings.map(({ id, previousId }) => ({ id, previousId }))).toEqual([
      { id: 'section/intro-now', previousId: 'section/intro' },
      { id: 'section/intro-now/install-with-npm', previousId: 'section/intro/install-with-npm' },
      { id: 'section/plain', previousId: undefined },
      { id: 'section/plain/install-with-npm', previousId: undefined },
    ]);
  });
});

describe('sanitizeMarkdownSource', () => {
  it('sanitizes markup when sanitize is true and no hook', () => {
    const out = sanitizeMarkdownSource('<img src=x onerror=alert(1)>', {
      sanitize: true,
    });
    expect(out).not.toContain('onerror');
  });

  it('strips javascript: href from anchor when sanitize is true', () => {
    const raw = "123<a href='\u2028javascript:alert(1)'>I am a dolphin too!</a>";
    const out = sanitizeMarkdownSource(raw, { sanitize: true });
    expect(out).not.toMatch(/javascript:/i);
    expect(out).toContain('I am a dolphin too!');
  });
});

describe('isMarkdocAst', () => {
  const node = { $$mdtype: 'Node', type: 'text', attributes: { content: 'hi' }, children: [] };
  const tag = { $$mdtype: 'Tag', name: 'p', attributes: {}, children: ['hi'] };

  it('accepts a single node and a list of nodes', () => {
    expect(isMarkdocAst(node)).toBe(true);
    expect(isMarkdocAst([node, node])).toBe(true);
  });

  it('rejects a schema object stored under a property named description', () => {
    expect(isMarkdocAst({ type: 'string', description: 'What the item is.' })).toBe(false);
  });

  it('rejects strings, empty arrays and nullish values', () => {
    expect(isMarkdocAst('plain text')).toBe(false);
    expect(isMarkdocAst([])).toBe(false);
    expect(isMarkdocAst(undefined)).toBe(false);
    expect(isMarkdocAst(null)).toBe(false);
  });

  it('rejects an array that only partly looks like an AST', () => {
    expect(isMarkdocAst([node, { type: 'string' }])).toBe(false);
    expect(isMarkdocAst([tag, 'text'])).toBe(false);
  });
});

describe('isRenderableTree', () => {
  const tag = { $$mdtype: 'Tag', name: 'p', attributes: {}, children: ['hi'] };
  const node = { $$mdtype: 'Node', type: 'text', attributes: { content: 'hi' }, children: [] };

  it('accepts a list of tags with text between them', () => {
    expect(isRenderableTree([tag, 'text', tag])).toBe(true);
  });

  it('rejects text alone, text next to parsed nodes and an empty list', () => {
    expect(isRenderableTree(['a', 'b'])).toBe(false);
    expect(isRenderableTree([node, 'text'])).toBe(false);
    expect(isRenderableTree([])).toBe(false);
  });
});

describe('partial heading scope', () => {
  const makePartialNode = (variables?: Record<string, unknown>): Node =>
    ({
      type: 'tag',
      tag: 'partial',
      attributes: { file: '/_partials/p.md', ...(variables ? { variables } : {}) },
      children: [],
    }) as unknown as Node;

  it('resolveMarkdocHeadingIds scopes a partial tag so its headings resolve at render', () => {
    const partial = makePartialNode({ tone: 'formal' });

    resolveMarkdocHeadingIds([makeParagraphNode('intro'), partial], 'offers/listoffers', 'request');

    expect(partial.attributes.variables).toEqual({
      tone: 'formal',
      $$apiDocsHeadingScope: { operationId: 'offers/listoffers', deepLinkSuffix: 'request' },
    });
  });

  it('resolveMarkdocHeadingIds scopes a partial nested below the top level', () => {
    const partial = makePartialNode();
    const list = {
      type: 'list',
      attributes: {},
      children: [{ type: 'item', attributes: {}, children: [partial] }],
    } as unknown as Node;

    resolveMarkdocHeadingIds([list], 'pets/getpet', undefined);

    expect(partial.attributes.variables?.$$apiDocsHeadingScope).toEqual({
      operationId: 'pets/getpet',
      deepLinkSuffix: undefined,
    });
  });

  it('extractMarkdownSections scopes a partial in an overview description to the page itself', () => {
    const partial = makePartialNode();
    vi.mocked(parseMarkdown).mockReturnValue([makeParagraphNode('intro'), partial]);

    extractMarkdownSections('ignored', undefined, '');

    expect(partial.attributes.variables?.$$apiDocsHeadingScope).toEqual({
      operationId: '',
      deepLinkSuffix: 'section',
    });
  });

  it('extractMarkdownSections scopes a partial nested inside a list item to the enclosing section', () => {
    const partial = makePartialNode();
    const heading = {
      type: 'heading',
      attributes: { level: 1 },
      children: [makeTextNode('Intro')],
    } as unknown as Node;
    const list = {
      type: 'list',
      attributes: {},
      children: [{ type: 'item', attributes: {}, children: [partial] }],
    } as unknown as Node;
    vi.mocked(parseMarkdown).mockReturnValue([heading, list]);

    extractMarkdownSections('ignored', undefined, '');

    expect(partial.attributes.variables?.$$apiDocsHeadingScope).toEqual({
      operationId: 'section/intro',
      deepLinkSuffix: undefined,
    });
  });

  it('extractMarkdownSections scopes a partial under a top-level heading to that section', () => {
    const partial = makePartialNode();
    const heading = {
      type: 'heading',
      attributes: { level: 1 },
      children: [makeTextNode('Intro')],
    } as unknown as Node;
    vi.mocked(parseMarkdown).mockReturnValue([heading, partial]);

    extractMarkdownSections('ignored', undefined, 'offers', true);

    expect(partial.attributes.variables?.$$apiDocsHeadingScope).toEqual({
      operationId: 'offers/intro',
      deepLinkSuffix: undefined,
    });
  });
});
