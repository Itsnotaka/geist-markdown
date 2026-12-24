// The documents the four apps show. Complete: the browser lays out all of it. Lazy: only what is near the screen, through
// content-visibility, which the font's package uses on its pieces and which style.css gives the other contenders' blocks.
export const sizes = [5000, 50000]        // in characters
export const layouts = ['complete', 'lazy']
export const pages = sizes.flatMap(size => layouts.map(layout => ({ size, layout, name: `${size}-${layout}` })))
