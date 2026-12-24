export interface Options {
  /** Have the browser shape a piece only when it comes near the screen. Heights are a guess until then. Default: true. */
  lazy?: boolean
  /** Write the text for WebKit. Default: render() asks the browser, html() writes it always, since all browsers draw it. */
  webkit?: boolean
}

/** Draws the document in an element with the class `markdown`. Call it again with new text: it only touches what changed.
 *  Without text it takes over the pieces of html() that are there. A boolean in place of options is `webkit`. */
export function render(el: Element, md?: string, options?: Options | boolean): void
/** The document as HTML, to put inside `<div class="markdown">` with nothing around it. render() can take it over. */
export function html(md: string, options?: Options): string
/** Moves the pieces to their exact place now, by less than a pixel. It happens by itself before the next paint. */
export function align(el: Element): void
/** The text to put in one text node, or to give to another text engine. */
export function flat(md: string, webkit?: boolean): string
export function isWebKit(): boolean
/** The pieces render() makes, and the text it puts in each. */
export function split(md: string, size?: number): string[]
export function shaped(piece: string, index: number, webkit?: boolean): string
