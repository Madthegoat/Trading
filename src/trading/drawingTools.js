export const TOOL_META = {
  cursor: { label: 'Cursor / Crosshair', short: 'Cursor', key: 'V' },
  trendline: { label: 'Trendline', short: 'Trendline', key: 'T' },
  horizontal: { label: 'Horizontal S/R Line', short: 'S/R line', key: 'H' },
  ray: { label: 'Ray', short: 'Ray', key: 'R' },
  channel: { label: 'Parallel Channel', short: 'Channel', key: 'C' },
  long: { label: 'Long Position Tool', short: 'Long', key: 'L' },
  short: { label: 'Short Position Tool', short: 'Short', key: 'S' },
  rect: { label: 'Rectangle / Zone Box', short: 'Zone box', key: 'B' },
  text: { label: 'Text Note', short: 'Text note', key: 'N' },
};

export const TOOL_HINTS = {
  trendline: 'Trendline — click the start, then click the end. Esc cancels.',
  horizontal: 'Support / resistance — click a price level. Esc cancels.',
  ray: 'Ray — click the start, then click a point in the direction. Esc cancels.',
  channel: 'Parallel channel — click the start, click the end, then set the width. Esc cancels.',
  long: 'Long position — click the entry, then click the stop loss. TP follows the R:R setting.',
  short: 'Short position — click the entry, then click the stop loss. TP follows the R:R setting.',
  rect: 'Zone box — click two opposite corners. Esc cancels.',
  text: 'Text note — click the chart, type the note, then press Enter.',
};

export const TOOL_ORDER = ['cursor', 'trendline', 'horizontal', 'ray', 'channel', 'long', 'short', 'rect', 'text'];
