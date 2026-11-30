/**
 * This file contains functions that are used internally by mermaid
 * and is not intended to be used by the end user.
 */
// @ts-ignore TODO: Investigate D3 issue
import { select } from 'd3';
import {
  COMMENT,
  compile,
  KEYFRAMES,
  LAYER,
  MEDIA,
  middleware,
  SCOPE,
  serialize,
  stringify,
  SUPPORTS,
} from 'stylis';
import DOMPurify from 'dompurify';
import { isEmpty } from 'es-toolkit/compat';
import { addSVGa11yTitleDescription, setA11yDiagramInfo } from './accessibility.js';
import assignWithDepth from './assignWithDepth.js';
import * as configApi from './config.js';
import { getEffectiveHtmlLabels } from './config.js';
import type { MermaidConfig } from './config.type.js';
import { addDiagrams } from './diagram-api/diagram-orchestration.js';
import { detectType } from './diagram-api/detectType.js';
import type { DiagramCode, DiagramMetadata, DiagramStyleClassDef } from './diagram-api/types.js';
import { Diagram } from './Diagram.js';
import { attachErrorDiagnostic } from './errorDiagnostics.js';
import type { DiagnosticError } from './errorDiagnostics.js';
import { evaluate, removeScript } from './diagrams/common/common.js';
import errorRenderer from './diagrams/error/errorRenderer.js';
import { attachFunctions } from './interactionDb.js';
import { log, setLogLevel } from './logger.js';
import { profiler } from './profiler.js';
import { preprocessDiagram } from './preprocess.js';
import { escapeCssIdentifier } from './rendering-util/rendering-elements/edgeStepAnimation.js';
import getStyles, { cssStyleSheetToString } from './styles.js';
import theme from './themes/index.js';
import type {
  D3HtmlSelection,
  D3Selection,
  ParseOptions,
  ParseResult,
  RenderResult,
} from './types.js';
import { decodeEntities, getErrorMessage } from './utils.js';
import { toBase64 } from './utils/base64.js';
import { sanitizeCss, sanitizeFontFamily } from './utils/sanitizeDirective.js';

const MAX_TEXTLENGTH = 50_000;
const RAW_COMMENT_OVERHEAD_MULTIPLIER = 10;
const MAX_TEXTLENGTH_EXCEEDED_MSG =
  'graph TB;a[Maximum text size in diagram exceeded];style a fill:#faa';

const SECURITY_LVL_SANDBOX = 'sandbox';
const SECURITY_LVL_LOOSE = 'loose';

const XMLNS_SVG_STD = 'http://www.w3.org/2000/svg';
const XMLNS_XLINK_STD = 'http://www.w3.org/1999/xlink';
const XMLNS_XHTML_STD = 'http://www.w3.org/1999/xhtml';

// ------------------------------
// iFrame
const IFRAME_WIDTH = '100%';
const IFRAME_HEIGHT = '100%';
const IFRAME_STYLES = 'border:0;margin:0;';
const IFRAME_BODY_STYLE = 'margin:0';
const IFRAME_SANDBOX_OPTS = 'allow-top-navigation-by-user-activation allow-popups';
const IFRAME_NOT_SUPPORTED_MSG = 'The "iframe" tag is not supported by your browser.';

// DOMPurify settings for svgCode
const DOMPURIFY_TAGS = ['foreignobject'];
const DOMPURIFY_ATTR = ['dominant-baseline'];

let sandboxTargetHookInstalled = false;
let preserveSandboxAnchorTopTarget = false;
const sandboxTopTargetAnchors = new WeakSet<Element>();

const ensureSandboxTargetHook = (): void => {
  if (sandboxTargetHookInstalled) {
    return;
  }
  // Ensure common.ts's DOMPurify hooks are installed first so our sandbox afterSanitizeAttributes
  // hook always runs after them and strips arbitrary non-_top target attributes in sandbox mode.
  removeScript('');
  sandboxTargetHookInstalled = true;
  DOMPurify.addHook('beforeSanitizeAttributes', (node) => {
    if (
      preserveSandboxAnchorTopTarget &&
      node.tagName?.toLowerCase() === 'a' &&
      node.getAttribute('target') === '_top'
    ) {
      sandboxTopTargetAnchors.add(node);
    }
  });
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (!preserveSandboxAnchorTopTarget) {
      return;
    }
    if (sandboxTopTargetAnchors.has(node)) {
      sandboxTopTargetAnchors.delete(node);
      if (node.hasAttribute('href') || node.hasAttribute('xlink:href')) {
        node.setAttribute('target', '_top');
      } else {
        node.removeAttribute('target');
      }
      return;
    }
    if (node.hasAttribute('target')) {
      node.removeAttribute('target');
    }
  });
};

const isLineTerminatorCode = (code: number): boolean =>
  code === 0x0a || code === 0x0d || code === 0x2028 || code === 0x2029;

/**
 * Checks whether raw diagram text exceeds `maxTextSize` before running full
 * preprocessing (YAML frontmatter, directives, HTML quote normalization).
 *
 * Comment-padded diagrams whose non-comment content fits within `maxTextSize`
 * remain allowed up to a hard raw ceiling (`maxTextSize * 10`), preserving
 * compatibility with comment-heavy diagrams while bounding preprocessing work.
 */
function exceedsRawMaxTextSize(text: string, maxTextSize: number): boolean {
  if (text.length <= maxTextSize) {
    return false;
  }
  if (text.length > maxTextSize * RAW_COMMENT_OVERHEAD_MULTIPLIER) {
    return true;
  }
  let nonCommentLength = 0;
  let i = 0;
  const len = text.length;
  while (i < len) {
    const lineStart = i;
    let lineContentEnd = i;
    while (lineContentEnd < len && !isLineTerminatorCode(text.charCodeAt(lineContentEnd))) {
      lineContentEnd++;
    }
    let lineEnd = len;
    if (lineContentEnd < len) {
      lineEnd =
        text.charCodeAt(lineContentEnd) === 0x0d && text.charCodeAt(lineContentEnd + 1) === 0x0a
          ? lineContentEnd + 2
          : lineContentEnd + 1;
    }
    let j = lineStart;
    while (j < lineContentEnd && (text[j] === ' ' || text[j] === '\t')) {
      j++;
    }
    const isCommentLine =
      j + 2 < lineContentEnd && text[j] === '%' && text[j + 1] === '%' && text[j + 2] !== '{';
    if (!isCommentLine) {
      nonCommentLength += lineEnd - lineStart;
      if (nonCommentLength > maxTextSize) {
        return true;
      }
    }
    i = lineEnd;
  }
  return false;
}

function processAndSetConfigs(text: string) {
  const processed = preprocessDiagram(text);
  configApi.reset();
  // The config needs the diagram type to apply that type's appearance defaults. Text
  // matching nothing leaves the global defaults in charge; parse raises the real error.
  let diagramType: string | undefined;
  try {
    diagramType = detectType(processed.code.cleaned, configApi.getConfig());
  } catch {
    diagramType = undefined;
  }
  configApi.setDiagramConfigScope(diagramType);
  configApi.addDirective(processed.config ?? {});
  return processed;
}

/**
 * Parse the text and validate the syntax.
 * @param text - The mermaid diagram definition.
 * @param parseOptions - Options for parsing. @see {@link ParseOptions}
 * @returns An object with the `diagramType` set to type of the diagram if valid. Otherwise `false` if parseOptions.suppressErrors is `true`.
 * @throws Error if the diagram is invalid and parseOptions.suppressErrors is false or not set.
 */
async function parse(
  text: string,
  parseOptions: ParseOptions & { suppressErrors: true }
): Promise<ParseResult | false>;
async function parse(text: string, parseOptions?: ParseOptions): Promise<ParseResult>;
async function parse(text: string, parseOptions?: ParseOptions): Promise<ParseResult | false> {
  addDiagrams();
  let exceededMaxTextSize = false;
  try {
    const siteConfig = configApi.getSiteConfig();
    const siteMaxTextSize = siteConfig.maxTextSize ?? MAX_TEXTLENGTH;
    const isMaxTextSizeSecure = (siteConfig.secure ?? []).includes('maxTextSize');
    if (isMaxTextSizeSecure && exceedsRawMaxTextSize(text, siteMaxTextSize)) {
      exceededMaxTextSize = true;
      throw new Error('Maximum text size in diagram exceeded');
    }
    const { code, config } = processAndSetConfigs(text);
    if (code.cleaned.length > (configApi.getConfig().maxTextSize ?? MAX_TEXTLENGTH)) {
      exceededMaxTextSize = true;
      throw new Error('Maximum text size in diagram exceeded');
    }
    // Pass the whole DiagramCode object so diagrams that report source
    // positions see the same text (and frontmatter offset) that render() uses.
    const diagram = await Diagram.fromText(
      code,
      parseOptions?.suppressErrors ? { suppressErrorDiagnostic: true } : undefined
    );
    return { diagramType: diagram.type, config };
  } catch (error) {
    if (parseOptions?.suppressErrors) {
      return false;
    }
    if (!exceededMaxTextSize) {
      attachErrorDiagnostic(error, text);
    }
    throw error;
  } finally {
    configApi.setDiagramConfigScope(undefined);
  }
}

/**
 * Create a CSS style that starts with the given class name, then the element,
 * with an enclosing block that has each of the cssClasses followed by !important;
 * @param cssClass - CSS class name
 * @param element - CSS element
 * @param cssClasses - list of CSS styles to append after the element
 * @returns - the constructed string
 */
export const cssImportantStyles = (
  cssClass: string,
  element: string,
  cssClasses: string[] = []
): string => {
  const declarationBlock =
    sanitizeCss(`{ ${cssClasses.join(' !important; ')} !important; }`) || '{}';
  return `.${cssClass} ${element} ${declarationBlock}`;
};

/**
 * Create the user styles
 * @internal
 * @param  config - configuration that has style and theme settings to use
 * @param  classDefs - the classDefs in the diagram text. Might be null if none were defined. Usually is the result of a call to getClasses(...)
 * @returns  the string with all the user styles
 */
export const createCssStyles = (
  config: MermaidConfig,
  classDefs: Map<string, DiagramStyleClassDef> | null | undefined = new Map()
): string => {
  const cssStyles = new CSSStyleSheet();

  // user provided theme CSS info
  if (config.fontFamily !== undefined) {
    const safeFontFamily = sanitizeFontFamily(config.fontFamily);
    if (safeFontFamily) {
      cssStyles.insertRule(
        `:root { --mermaid-font-family: ${safeFontFamily}}`,
        cssStyles.cssRules.length
      );
    }
  }
  if (config.altFontFamily !== undefined) {
    const safeAltFontFamily = sanitizeFontFamily(config.altFontFamily);
    if (safeAltFontFamily) {
      cssStyles.insertRule(
        `:root { --mermaid-alt-font-family: ${safeAltFontFamily}}`,
        cssStyles.cssRules.length
      );
    }
  }

  // classDefs defined in the diagram text
  if (classDefs instanceof Map) {
    const htmlLabels = getEffectiveHtmlLabels(config);

    const cssHtmlElements = ['> *', 'span']; // TODO make a constant
    const cssShapeElements = ['rect', 'polygon', 'ellipse', 'circle', 'path']; // TODO make a constant

    const cssElements = htmlLabels ? cssHtmlElements : cssShapeElements;

    // create the CSS styles needed for each styleClass definition and css element
    classDefs.forEach((styleClassDef) => {
      // create the css styles for each cssElement and the styles (only if there are styles)
      if (!isEmpty(styleClassDef.styles)) {
        cssElements.forEach((cssElement) => {
          cssStyles.insertRule(
            cssImportantStyles(styleClassDef.id, cssElement, styleClassDef.styles),
            cssStyles.cssRules.length
          );
        });
      }
      // create the css styles for the tspan element and the text styles (only if there are textStyles)
      if (!isEmpty(styleClassDef.textStyles)) {
        cssStyles.insertRule(
          cssImportantStyles(
            styleClassDef.id,
            'tspan',
            (styleClassDef?.textStyles || []).map((s) => s.replace('color', 'fill'))
          ),
          cssStyles.cssRules.length
        );
      }
    });
  }

  let cssString = '';
  if (config.themeCSS !== undefined) {
    const safeThemeCss = sanitizeCss(config.themeCSS);
    if (safeThemeCss) {
      if (typeof cssStyles.replaceSync === 'function') {
        const themeCssStyleSheet = new CSSStyleSheet();
        themeCssStyleSheet.replaceSync(safeThemeCss);
        cssString = cssStyleSheetToString(themeCssStyleSheet) + '\n';
      } else {
        /**
         * Ideally we'd do a `CSSStyleSheet.replaceSync`, but it's not supported
         * in some older browsers and in JSDOM.
         */
        cssString += `${safeThemeCss}\n`;
      }
    }
  }

  return cssString + cssStyleSheetToString(cssStyles);
};

/**
 * Use `stylis` to compile the CSS to only apply to the given namespace.
 *
 * This will also remove some newer CSS features (e.g. nesting) to better
 * support older browsers and does some minification. It also removes some
 * at-rules that can't be namespaced.
 *
 * @internal
 * @param namespace - the namespace to add in front of all the CSS styles, e.g. `#idOfSvgElement`
 * @param css - the CSS styles to add the namespace to.
 * @see https://github.com/thysultan/stylis
 *
 * @example
 * // Returns `#id .class1{fill:red;}`
 * compileCSS('#id', `.class1 { fill: red }`)
 */
const compileCSS = (namespace: `#${string}`, css: string) => {
  return serialize(
    compile(`${namespace}{${css}}`),
    middleware([
      function addNamespace(element, _index, _children, _callback) {
        /**
         * CSS normally automatically adds the `&` selector in front of each
         * element. But, if there's already an `&` selector, it doesn't add this.
         *
         * This code will explicitly make sure it's always added, to ensure
         * that the CSS never applies outside the SVG.
         *
         * E.g. `#svgId { .nested-class :not(&) { fill: red } }` will be
         * transformed to `#svgId { & .nested-class :not(&) { fill: red } }`
         */
        if (element.type === 'rule' && Array.isArray(element.props)) {
          if (element.parent && element.parent.type === KEYFRAMES) {
            /**
             * Don't namespace CSSKeyframeRule, since they don't have selectors.
             */
            return;
          }
          element.props = element.props.map((prop) => {
            /**
             * For the root selector `& { ... }`, allow limited inherited
             * styles to not be namespaced.
             * These won't do anything to the `<svg>`, but will be inherited by
             * children with a lower specificity than SVG presentation attributes.
             */
            if (
              prop === namespace &&
              Array.isArray(element.children) &&
              element.children.every((child) => {
                if (child.type !== 'decl') {
                  return false;
                }
                const allowedProps = new Set<typeof child.props>([
                  'font-family',
                  'font-size',
                  'fill',
                ]);
                return allowedProps.has(child.props);
              })
            ) {
              return prop;
            }

            const alreadyNamespaced =
              // If the prop already starts with the namespace followed by a space or >, then it's already namespaced.
              (prop.startsWith(`${namespace} `) || prop.startsWith(`${namespace}>`)) &&
              // Column combinators are not yet widely supported, it's not yet compressed to `${namespace}||`,
              // so we need to add an extra check for that
              !prop.startsWith(`${namespace} ||`);
            if (!alreadyNamespaced) {
              return `${namespace} ${prop}`;
            }
            return prop;
          });
        } else if (element.type.startsWith('@')) {
          // Only allow certain at-rules to avoid namespace escape.
          //
          // Nested ones are allowed, since they'd get namespaced appropriately.
          // @keyframes are required for Mermaid's animation features, even
          // if they can potentially pollute the page.

          /**
           * At-rules that contain nested rules.
           *
           * @see {@link https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@container}
           */
          const nestedAtRules = [
            MEDIA,
            SUPPORTS,
            LAYER,
            SCOPE,
            '@container',
            '@starting-style',
          ] as const;
          const allowedAtRules = [
            ...nestedAtRules,
            KEYFRAMES, // needed for Mermaid's animation feature
          ] as const;
          if (!allowedAtRules.includes(element.type as (typeof allowedAtRules)[number])) {
            log.warn(`Removing unsupported at-rule ${element.type} from CSS`);
            element.type = COMMENT;
          }
        }
      },
      stringify,
    ])
  );
};

export const createUserStyles = (
  config: MermaidConfig,
  graphType: string,
  classDefs: Map<string, DiagramStyleClassDef> | undefined,
  // CSS selector for the SVG element, e.g. `#idOfSvgElement`
  svgId: `#${string}`
): string => {
  const userCSSstyles = createCssStyles(config, classDefs);
  const allStyles = getStyles(
    graphType,
    userCSSstyles,
    { ...config.themeVariables, theme: config.theme, look: config.look },
    svgId
  );
  return compileCSS(svgId, allStyles);
};

/**
 * Clean up svgCode. Do replacements needed
 *
 * @param svgCode - the code to clean up
 * @param inSandboxMode - security level
 * @param useArrowMarkerUrls - should arrow marker's use full urls? (vs. just the anchors)
 * @returns the cleaned up svgCode
 */
export const cleanUpSvgCode = (
  svgCode = '',
  inSandboxMode: boolean,
  useArrowMarkerUrls: boolean
): string => {
  let cleanedUpSvg = svgCode;

  // Replace marker-end urls with just the # anchor (remove the preceding part of the URL)
  if (!useArrowMarkerUrls && !inSandboxMode) {
    cleanedUpSvg = cleanedUpSvg.replace(
      /marker-end="url\([\d+./:=?A-Za-z-]*?#/g,
      'marker-end="url(#'
    );
  }

  cleanedUpSvg = decodeEntities(cleanedUpSvg);

  // replace old br tags with newer style
  cleanedUpSvg = cleanedUpSvg.replace(/<br>/g, '<br/>');

  return cleanedUpSvg;
};

/**
 * Put the svgCode into an iFrame. Return the iFrame code
 *
 * @param svgCode - the svg code to put inside the iFrame
 * @param svgElement - the d3 node that has the current svgElement so we can get the height from it
 * @returns  - the code with the iFrame that now contains the svgCode
 */
export const putIntoIFrame = (svgCode = '', svgElement?: SVGSVGElement): string => {
  const height = svgElement?.viewBox?.baseVal?.height
    ? svgElement.viewBox.baseVal.height + 'px'
    : IFRAME_HEIGHT;
  const base64encodedSrc = toBase64(`<body style="${IFRAME_BODY_STYLE}">${svgCode}</body>`);
  return `<iframe style="width:${IFRAME_WIDTH};height:${height};${IFRAME_STYLES}" src="data:text/html;charset=UTF-8;base64,${base64encodedSrc}" sandbox="${IFRAME_SANDBOX_OPTS}">
  ${IFRAME_NOT_SUPPORTED_MSG}
</iframe>`;
};

/**
 * Append an enclosing div, then svg, then g (group) to the d3 parentRoot. Set attributes.
 * Only set the style attribute on the enclosing div if divStyle is given.
 * Only set the xmlns:xlink attribute on svg if svgXlink is given.
 * Return the last node appended
 *
 * @param parentRoot - the d3 node to append things to
 * @param id - the value to set the id attr to
 * @param enclosingDivId - the id to set the enclosing div to
 * @param divStyle - if given, the style to set the enclosing div to
 * @param svgXlink - if given, the link to set the new svg element to
 * @returns - returns the parentRoot that had nodes appended
 */
export const appendDivSvgG = (
  parentRoot: D3HtmlSelection<HTMLElement> | D3HtmlSelection<Element>,
  id: string,
  enclosingDivId: string,
  divStyle?: string,
  svgXlink?: string
) => {
  const enclosingDiv = parentRoot.append('div');
  enclosingDiv.attr('id', enclosingDivId);
  if (divStyle) {
    enclosingDiv.attr('style', divStyle);
  }

  const svgNode = enclosingDiv
    .append('svg')
    .attr('id', id)
    .attr('width', '100%')
    .attr('xmlns', XMLNS_SVG_STD);
  if (svgXlink) {
    svgNode.attr('xmlns:xlink', svgXlink);
  }

  svgNode.append('g');
  return parentRoot;
};

/**
 * Append an iFrame node to the given parentNode and set the id, style, and 'sandbox' attributes
 *  Return the appended iframe d3 node
 *
 * @param parentNode - the d3 node to append the iFrame node to
 * @param iFrameId - id to use for the iFrame
 * @returns the appended iframe d3 node
 */
function sandboxedIframe(
  parentNode: D3HtmlSelection<Element> | D3HtmlSelection<HTMLElement>,
  iFrameId: string
) {
  return parentNode
    .append('iframe')
    .attr('id', iFrameId)
    .attr('style', 'width: 100%; height: 100%;')
    .attr('sandbox', '');
}

/**
 * Remove any existing elements from the given document
 *
 * @param doc - the document to removed elements from
 * @param id - id for any existing SVG element
 * @param divSelector - selector for any existing enclosing div element
 * @param iFrameSelector - selector for any existing iFrame element
 */
export const removeExistingElements = (
  doc: Document,
  id: string,
  divId: string,
  iFrameId: string
) => {
  // Remove existing SVG element if it exists
  doc.getElementById(id)?.remove();
  // Remove previous temporary element if it exists
  // Both div and iframe needs to be cleared in case there is a config change happening between renders.
  doc.getElementById(divId)?.remove();
  doc.getElementById(iFrameId)?.remove();
};

/**
 * @deprecated - use the `mermaid.render` function instead of `mermaid.mermaidAPI.render`
 *
 * Deprecated for external use.
 */

const renderDiagram = async function (
  id: string,
  text: string,
  svgContainingElement?: Element
): Promise<RenderResult> {
  addDiagrams();

  if (injected.profiling) {
    profiler.start('render');
  }

  let tempElement: Element | null = null;
  let tempElementId = '';
  let keepErrorElement = false;
  let errorDiagramToClear: Diagram | undefined;

  const removeTempElements = () => {
    // -------------------------------------------------------------------------------
    // Remove the temporary HTML element if appropriate
    if (tempElement && 'remove' in tempElement) {
      tempElement.remove();
      tempElement = null;
      return;
    }
    if (tempElementId) {
      const node = document.getElementById(tempElementId);
      if (node && 'remove' in node) {
        node.remove();
      }
    }
  };

  try {
    const rawInputText = text;
    const siteConfig = configApi.getSiteConfig();
    const siteMaxTextSize = siteConfig.maxTextSize ?? MAX_TEXTLENGTH;
    const isMaxTextSizeSecure = (siteConfig.secure ?? []).includes('maxTextSize');

    let processed: ReturnType<typeof processAndSetConfigs> | undefined;
    let preprocessingError: unknown;
    let exceededMaxTextSize = false;
    if (isMaxTextSizeSecure && exceedsRawMaxTextSize(text, siteMaxTextSize)) {
      configApi.reset();
      exceededMaxTextSize = true;
    } else {
      try {
        processed = processAndSetConfigs(text);
      } catch (error) {
        // Defer the error until the SVG exists, using only the site's configuration.
        preprocessingError = error;
        configApi.reset();
      }
    }
    // Keep the DiagramCode object, not just the cleaned string: diagrams that
    // report source positions need `withComments` and `frontmatterLineOffset`,
    // and dropping them here silently disabled that on the render path while
    // `parse()` still had them.
    let code: DiagramCode | undefined = processed?.code;
    text = code?.cleaned ?? text;

    const config = configApi.getConfig();
    log.debug(config);

    // Check the maximum allowed text size. `Diagram.fromText` separately caps the
    // comment-preserving variant, which only diagrams that report source
    // positions ever parse.
    if (exceededMaxTextSize || text.length > (config?.maxTextSize ?? MAX_TEXTLENGTH)) {
      text = MAX_TEXTLENGTH_EXCEEDED_MSG;
      const exceededCode = {
        raw: text,
        cleaned: text,
        withComments: text,
        frontmatterLineOffset: 0,
      };
      code = exceededCode;
      processed = { code: exceededCode, title: undefined, config: {} };
      preprocessingError = undefined;
    }

    const idSelector = `#${escapeCssIdentifier(id)}` as const;
    const iFrameID = 'i' + id;
    const enclosingDivID = 'd' + id;
    const enclosingDivID_selector = `#${escapeCssIdentifier(enclosingDivID)}`;

    let root: D3HtmlSelection<HTMLElement> | D3HtmlSelection<Element> = select(document.body);

    const isSandboxed = config.securityLevel === SECURITY_LVL_SANDBOX;
    const isLooseSecurityLevel = config.securityLevel === SECURITY_LVL_LOOSE;
    tempElementId = isSandboxed ? iFrameID : enclosingDivID;

    const safeFontFamily = sanitizeFontFamily(config.fontFamily);

    // -------------------------------------------------------------------------------
    // Define the root d3 node
    // In regular execution the svgContainingElement will be the element with a mermaid class

    if (svgContainingElement !== undefined) {
      if (svgContainingElement) {
        svgContainingElement.innerHTML = '';
      }

      if (isSandboxed) {
        // If we are in sandboxed mode, we do everything mermaid related in a (sandboxed )iFrame
        const iframe = sandboxedIframe(select(svgContainingElement), iFrameID);
        tempElement = iframe.node();
        root = select(iframe.nodes()[0].contentDocument!.body);
        root.node()!.style.margin = '0';
      } else {
        root = select(svgContainingElement);
      }
      appendDivSvgG(
        root,
        id,
        enclosingDivID,
        safeFontFamily ? `font-family: ${safeFontFamily}` : undefined,
        XMLNS_XLINK_STD
      );
      if (!isSandboxed) {
        tempElement = root.node()?.lastElementChild ?? null;
      }
    } else {
      // No svgContainingElement was provided

      // If there is an existing element with the id, we remove it. This likely a previously rendered diagram
      removeExistingElements(document, id, enclosingDivID, iFrameID);

      // Add the temporary div used for rendering with the enclosingDivID.
      // This temporary div will contain a svg with the id == id

      if (isSandboxed) {
        // If we are in sandboxed mode, we do everything mermaid related in a (sandboxed) iFrame
        const iframe = sandboxedIframe(select(document.body), iFrameID);
        tempElement = iframe.node();
        root = select(iframe.nodes()[0].contentDocument!.body);
        root.node()!.style.margin = '0';
      } else {
        root = select('body');
      }

      appendDivSvgG(root, id, enclosingDivID);
      if (!isSandboxed) {
        tempElement = root.node()?.lastElementChild ?? null;
      }
    }

    // -------------------------------------------------------------------------------
    // Create the diagram

    // Important that we do not create the diagram until after the directives have been included
    let diag: Diagram;
    let parseEncounteredException;

    try {
      if (!processed || !code) {
        throw preprocessingError;
      }
      diag = injected.profiling
        ? await profiler.span('parse', () => Diagram.fromText(code, { title: processed.title }))
        : await Diagram.fromText(code, { title: processed.title });
    } catch (error) {
      attachErrorDiagnostic(error, rawInputText, {
        cleanedText: code?.cleaned,
        frontmatterLineOffset: code?.frontmatterLineOffset ?? 0,
      });
      if (config.suppressErrorRendering) {
        throw error;
      }
      diag = await Diagram.fromText('error');
      errorDiagramToClear = diag;
      parseEncounteredException = error;
      // Let the error diagram show what actually went wrong, not just "Syntax error in text"
      diag.db.setErrorMessage?.(getErrorMessage(error));
      const diagnostic =
        error !== null && typeof error === 'object' && 'diagnostic' in error
          ? (error as DiagnosticError).diagnostic
          : undefined;
      if (diagnostic) {
        diag.db.setErrorDiagnostic?.(diagnostic);
      }
    }

    // Get the temporary div element containing the svg
    const element = root.select<HTMLDivElement>(enclosingDivID_selector).node()!;
    const diagramType = diag.type;

    // -------------------------------------------------------------------------------
    // Create and insert the styles (user styles, theme styles, config styles)

    // Insert an element into svg. This is where we put the styles
    const svg = element.firstChild!;
    const firstChild = svg.firstChild;
    const diagramClassDefs = diag.renderer.getClasses?.(text, diag);

    const rules = createUserStyles(config, diagramType, diagramClassDefs, idSelector);

    const style1 = document.createElement('style');
    style1.innerHTML = rules;
    svg.insertBefore(style1, firstChild);

    // -------------------------------------------------------------------------------
    // Draw the diagram with the renderer
    try {
      if (injected.profiling) {
        await profiler.span('draw', () => diag.renderer.draw(text, id, injected.version, diag));
      } else {
        await diag.renderer.draw(text, id, injected.version, diag);
      }
    } catch (e) {
      attachErrorDiagnostic(e, rawInputText, {
        cleanedText: code?.cleaned,
        diagramType,
        frontmatterLineOffset: code?.frontmatterLineOffset ?? 0,
      });
      if (!config.suppressErrorRendering) {
        const svgEl = root.select<SVGSVGElement>(`${enclosingDivID_selector} svg`).node();
        if (svgEl) {
          for (const child of [...svgEl.children]) {
            if (child.tagName.toLowerCase() !== 'style') {
              child.remove();
            }
          }
        }
        const errorDiag = await Diagram.fromText('error');
        try {
          errorDiag.db.setErrorMessage?.(getErrorMessage(e));
          const drawDiagnostic =
            e !== null && typeof e === 'object' && 'diagnostic' in e
              ? (e as DiagnosticError).diagnostic
              : undefined;
          if (drawDiagnostic) {
            errorDiag.db.setErrorDiagnostic?.(drawDiagnostic);
          }
          errorRenderer.draw(text, id, injected.version, errorDiag);
        } finally {
          errorDiag.db.clear?.();
        }
        keepErrorElement = true;
      }
      throw e;
    }

    // This is the d3 node for the svg element
    const svgNode = root.select<SVGSVGElement>(`${enclosingDivID_selector} svg`);
    const a11yTitle: string | undefined = diag.db.getAccTitle?.();
    const a11yDescr: string | undefined = diag.db.getAccDescription?.();
    addA11yInfo(diagramType, svgNode, a11yTitle, a11yDescr);
    // "paint after layout" tail: SVG serialization + sanitization, which can
    // dominate for very large diagrams. Wrapped in a closure so it can run inside a
    // profiler span — whose try/finally also guarantees the span can never leak —
    // while staying zero-cost in production, where the `injected.profiling` branch
    // (and every profiler reference) folds away to a plain `serializeSvg()` call.
    const serializeSvg = (): string => {
      // -------------------------------------------------------------------------------
      // Clean up SVG code
      svgNode.selectAll('foreignobject > *').attr('xmlns', XMLNS_XHTML_STD);

      // Fix for when the base tag is used
      let code: string = root.select<HTMLDivElement>(enclosingDivID_selector).node()!.innerHTML;

      log.debug('config.arrowMarkerAbsolute', config.arrowMarkerAbsolute);
      code = cleanUpSvgCode(code, isSandboxed, evaluate(config.arrowMarkerAbsolute));

      if (!isLooseSecurityLevel) {
        // Sanitize the svgCode using DOMPurify for both strict and sandbox security levels.
        // In sandbox mode, preserve `target="_top"` strictly on <a> elements with a surviving
        // href/xlink:href (for `allow-top-navigation-by-user-activation`) without globally
        // allowlisting `target` on <form>/<area> or arbitrary target values.
        const prevPreserve = preserveSandboxAnchorTopTarget;
        if (isSandboxed) {
          ensureSandboxTargetHook();
          preserveSandboxAnchorTopTarget = true;
        }
        try {
          code = DOMPurify.sanitize(code, {
            ADD_TAGS: DOMPURIFY_TAGS,
            ADD_ATTR: DOMPURIFY_ATTR,
            HTML_INTEGRATION_POINTS: { foreignobject: true },
          });
        } finally {
          preserveSandboxAnchorTopTarget = prevPreserve;
        }
      }

      if (isSandboxed) {
        const svgEl = root.select<SVGSVGElement>(`${enclosingDivID_selector} svg`).node()!;
        code = putIntoIFrame(code, svgEl);
      }

      attachFunctions();
      return code;
    };

    const svgCode: string = injected.profiling
      ? await profiler.span('serialize', serializeSvg)
      : serializeSvg();

    if (parseEncounteredException) {
      keepErrorElement = true;
      throw parseEncounteredException;
    }

    return {
      diagramType,
      svg: svgCode,
      bindFunctions: diag.db.bindFunctions,
    };
  } finally {
    errorDiagramToClear?.db.clear?.();
    if (!keepErrorElement) {
      removeTempElements();
    }
    if (injected.profiling) {
      profiler.stop(); // render
    }
  }
};

/**
 * Renders the diagram, holding the diagram config scope for exactly as long as the render.
 * Leaving it set would make `getConfig()` report the last diagram's appearance as the
 * global answer for every caller between renders.
 */
const render = async function (
  id: string,
  text: string,
  svgContainingElement?: Element
): Promise<RenderResult> {
  try {
    return await renderDiagram(id, text, svgContainingElement);
  } finally {
    configApi.setDiagramConfigScope(undefined);
  }
};

/**
 * @param  userOptions - Initial Mermaid options
 */
function initialize(userOptions: MermaidConfig = {}) {
  const options: MermaidConfig = assignWithDepth({}, userOptions);
  // Handle legacy location of font-family configuration
  if (options?.fontFamily && !options.themeVariables?.fontFamily) {
    if (!options.themeVariables) {
      options.themeVariables = {};
    }
    options.themeVariables.fontFamily = options.fontFamily;
  }

  // Set default options
  configApi.saveConfigFromInitialize(options);

  // Stylesheets gate their palette rules on the theme *name*, so an unrecognised name left
  // in place loads a palette that is then never rendered. Read the fallback from
  // `defaultConfig` so the schema's `theme.default` stays the one place it is written down.
  const fallbackTheme = configApi.defaultConfig.theme as keyof typeof theme;
  if (options?.theme && Object.hasOwn(theme, options.theme)) {
    // Todo merge with user options
    options.themeVariables = theme[options.theme as keyof typeof theme].getThemeVariables(
      options.themeVariables
    );
  } else if (options) {
    // Two values deliberately keep their name. `'null'` is the documented sentinel for
    // disabling the pre-defined themes, so normalising it would re-enable one; and an
    // absent theme needs no name written in, because `defaultConfig` already supplies the
    // same fallback. Anything else is a name no theme answers to, and is corrected here.
    if (options.theme != null && options.theme !== 'null') {
      options.theme = fallbackTheme;
    }
    options.themeVariables = theme[fallbackTheme].getThemeVariables(options.themeVariables);
  }

  const config =
    typeof options === 'object' ? configApi.setSiteConfig(options) : configApi.getSiteConfig();

  setLogLevel(config.logLevel);
  addDiagrams();
}

const getDiagramFromText = (text: string, metadata: Pick<DiagramMetadata, 'title'> = {}) => {
  const { code } = preprocessDiagram(text);
  // `code` is now a DiagramCode object; Diagram.fromText accepts either shape.
  return Diagram.fromText(code, metadata);
};

/**
 * Add accessibility (a11y) information to the diagram.
 *
 * @param diagramType - diagram type
 * @param svgNode - d3 node to insert the a11y title and desc info
 * @param a11yTitle - a11y title
 * @param a11yDescr - a11y description
 */
function addA11yInfo(
  diagramType: string,
  svgNode: D3Selection<SVGSVGElement>,
  a11yTitle?: string,
  a11yDescr?: string
): void {
  setA11yDiagramInfo(svgNode, diagramType);
  addSVGa11yTitleDescription(svgNode, a11yTitle, a11yDescr, svgNode.attr('id'));
}

/**
 * @internal - Use mermaid.function instead of mermaid.mermaidAPI.function
 */
export const mermaidAPI = Object.freeze({
  render,
  parse,
  getDiagramFromText,
  initialize,
  getConfig: configApi.getConfig,
  /**
   * @deprecated This function does nothing. It will be overwritten by the next
   *             call to {@link render} or {@link parse}.
   */
  setConfig: configApi.setConfig,
  getSiteConfig: configApi.getSiteConfig,
  updateSiteConfig: configApi.updateSiteConfig,
  reset: () => {
    configApi.reset();
  },
  globalReset: () => {
    configApi.reset(configApi.defaultConfig);
  },
  defaultConfig: configApi.defaultConfig,
});

setLogLevel(configApi.getConfig().logLevel);
configApi.reset(configApi.getConfig());
export default mermaidAPI;
