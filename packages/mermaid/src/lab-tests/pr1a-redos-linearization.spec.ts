import { describe, expect, it } from 'vitest';
import { cleanupComments } from '../diagram-api/comments.js';
import { preprocessDiagram } from '../preprocess.js';
import { detectDirective, encodeEntities } from '../utils.js';

describe('PR #1A ReDoS Linearization & Preprocessor Quote Hardening Suite', () => {
  describe('encodeEntities linear-time budget & byte-for-byte compatibility', () => {
    it('completes in <50ms on adversarial style/classDef payloads and <10ms on 20KB/500-line normal inputs', () => {
      // Warm up JIT once before timing measurements.
      encodeEntities('style A fill:#fff;\nclassDef c fill:#000;');

      const adversarialStyle = 'style' + ':#'.repeat(2_000);
      const t0 = performance.now();
      const styleOut = encodeEntities(adversarialStyle);
      expect(performance.now() - t0).toBeLessThan(50);
      expect(styleOut).toBe(adversarialStyle);

      const adversarialClassDef = 'classDef' + ':#'.repeat(2_000);
      const t1 = performance.now();
      const classDefOut = encodeEntities(adversarialClassDef);
      expect(performance.now() - t1).toBeLessThan(50);
      expect(classDefOut).toBe(adversarialClassDef);

      // 20KB normal diagram with 1 classDef + 500 ordinary lines (<10ms).
      const normalLines = ['flowchart LR', '  classDef primary fill:#eef4ff,stroke:#2563eb;'];
      for (let i = 0; i < 500; i++) {
        normalLines.push(
          `  Node_${i}["业务处理节点_${i} Gateway Service Payload"] --> Node_${i + 1}`
        );
      }
      const normal20Kb = normalLines.join('\n');
      expect(normal20Kb.length).toBeGreaterThan(20_000);
      const t2 = performance.now();
      const encodedNormal = encodeEntities(normal20Kb);
      expect(performance.now() - t2).toBeLessThan(10);
      expect(encodedNormal).toContain('classDef primary fill:#eef4ff,stroke:#2563eb\n');

      // 500 lines of `style N1 fill:#f00` WITHOUT trailing `;` (<10ms).
      const styleNoSemi = Array.from({ length: 500 }, (_, i) => `  style N${i} fill:#f00`).join(
        '\n'
      );
      const t3 = performance.now();
      const encodedNoSemi = encodeEntities(styleNoSemi);
      expect(performance.now() - t3).toBeLessThan(10);
      expect(encodedNoSemi).toBe(styleNoSemi);

      // Byte-for-byte backward compatibility on style/classDef hex color lines and entities.
      expect(encodeEntities('style A fill:#f9f,stroke:#333;')).toBe(
        'style A fill:#f9f,stroke:#333'
      );
      expect(encodeEntities('classDef hot fill:#ff0,color:#000;')).toBe(
        'classDef hot fill:#ff0,color:#000'
      );
      expect(
        encodeEntities('style this; is ; everything :something#not-nothing; and this too;')
      ).toBe('style this; is ; everything :something#not-nothing; and this too');
      expect(encodeEntities('Node #lt;1#gt; #amp; #35;')).toBe(
        'Node ﬂ°lt¶ß1ﬂ°gt¶ß ﬂ°amp¶ß ﬂ°°35¶ß'
      );
    });
  });

  describe('cleanupComments linear-time budget & CR-only line ending preservation', () => {
    it('completes in <50ms on 50KB indented whitespace and preserves CR-only and directive lines', () => {
      cleanupComments('%% warmup\nflowchart TD');

      const adversarialWhitespace = ('\n' + ' '.repeat(4)).repeat(10_000) + '%% tail';
      const started = performance.now();
      const cleaned = cleanupComments(adversarialWhitespace);
      expect(performance.now() - started).toBeLessThan(50);
      expect(cleaned).toBe('');

      const crOnly = cleanupComments('graph TD\r%% comment\rA-->B');
      expect(crOnly).not.toContain('%% comment');
      expect(crOnly).toContain('graph TD');
      expect(crOnly).toContain('A-->B');

      const normal = [
        '  %% regular comment',
        '%%{init: {"theme": "forest"}}%%',
        'flowchart LR',
        '  %% inner comment',
        '  A --> B',
      ].join('\n');
      const cleanedNormal = cleanupComments(normal);
      expect(cleanedNormal).not.toContain('regular comment');
      expect(cleanedNormal).not.toContain('inner comment');
      expect(cleanedNormal).toContain('%%{init: {"theme": "forest"}}%%');
      expect(cleanedNormal).toContain('A --> B');
    });
  });

  describe('preprocessDiagram & detectDirective linear-time budgets & HTML attribute quote hardening', () => {
    it('completes in <50ms on adversarial unclosed HTML tags and closing directive comments', () => {
      preprocessDiagram('<span class="x">warmup</span>');
      detectDirective('%%{init: {}}%%');

      const unclosedTags = '<a'.repeat(25_000);
      const t0 = performance.now();
      const preprocessed = preprocessDiagram(unclosedTags);
      expect(performance.now() - t0).toBeLessThan(50);
      expect(preprocessed.code.cleaned).toBe(unclosedTags);

      const closingDirectives = '%%}%%'.repeat(10_000);
      const t1 = performance.now();
      const directiveResult = detectDirective(closingDirectives);
      expect(performance.now() - t1).toBeLessThan(50);
      expect(directiveResult).toBeDefined();
    });

    it('prevents HTML attribute-breakout exploits during quote normalization in preprocessDiagram', () => {
      const parser = new DOMParser();

      const singleQuotedBreakout = preprocessDiagram(
        'flowchart TD\n  A["<span title=\'foo=\\" onerror=alert(1) x=\\"\'>ok</span>"]'
      );
      const spanMatch1 = /<span\b[^>]*>ok<\/span>/.exec(singleQuotedBreakout.code.cleaned);
      expect(spanMatch1).not.toBeNull();
      const doc1 = parser.parseFromString(spanMatch1![0], 'text/html');
      const span1 = doc1.querySelector('span');
      expect(span1).not.toBeNull();
      expect(span1!.getAttribute('onerror')).toBeNull();
      expect(span1!.getAttribute('title')).toContain('onerror=alert(1)');

      const rawDoubleInSingle = preprocessDiagram(
        'flowchart TD\n  A["<span title=\'foo=" onerror=alert(1) x="\'>ok</span>"]'
      );
      const spanMatch2 = /<span\b[^>]*>ok<\/span>/.exec(rawDoubleInSingle.code.cleaned);
      expect(spanMatch2).not.toBeNull();
      const doc2 = parser.parseFromString(spanMatch2![0], 'text/html');
      const span2 = doc2.querySelector('span');
      expect(span2).not.toBeNull();
      expect(span2!.getAttribute('onerror')).toBeNull();
      expect(span2!.getAttribute('title')).toContain('onerror=alert(1)');

      const doubleQuotedEmbeddedSingle = preprocessDiagram(
        'flowchart TD\n  A["<span title="it\'s onload=alert(1)">ok</span>"]'
      );
      expect(doubleQuotedEmbeddedSingle.code.cleaned).toContain("title='it&#39;s onload=alert(1)'");
    });
  });
});
