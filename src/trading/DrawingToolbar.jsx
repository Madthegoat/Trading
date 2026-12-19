import {
  ArrowDownRight,
  ArrowUpRight,
  Minus,
  MousePointer2,
  Navigation,
  Redo2,
  Square,
  Trash2,
  TrendingUp,
  Type,
  Undo2,
} from 'lucide-react';
import { TOOL_META } from './drawingTools.js';

const TOOL_ICONS = {
  cursor: MousePointer2,
  trendline: TrendingUp,
  horizontal: Minus,
  ray: Navigation,
  channel: Redo2,
  long: ArrowUpRight,
  short: ArrowDownRight,
  rect: Square,
  text: Type,
};

const TOOL_GROUPS = [
  ['cursor'],
  ['trendline', 'horizontal', 'ray', 'channel'],
  ['long', 'short'],
  ['rect', 'text'],
];

export default function DrawingToolbar({ tool, onToolChange, canUndo, onUndo, canRedo, onRedo, onClear, hasDrawings }) {
  return (
    <nav className="draw-toolbar" aria-label="Drawing tools">
      {TOOL_GROUPS.map((group, groupIndex) => (
        <div className="tool-group" key={group.join('-')}>
          {groupIndex > 0 ? <span className="tool-sep" aria-hidden="true" /> : null}
          {group.map((id) => {
            const Icon = TOOL_ICONS[id];
            const meta = TOOL_META[id];
            const active = tool === id;
            return (
              <button
                key={id}
                type="button"
                className={`tool-btn${active ? ' is-active' : ''}`}
                aria-label={meta.label}
                aria-pressed={active}
                data-tip={meta.label}
                onClick={() => onToolChange(active && id !== 'cursor' ? 'cursor' : id)}
              >
                <Icon size={17} strokeWidth={1.8} />
              </button>
            );
          })}
        </div>
      ))}

      <div className="tool-group">
        <span className="tool-sep" aria-hidden="true" />
        <button
          type="button"
          className="tool-btn"
          aria-label="Undo last drawing action"
          data-tip="Undo (Ctrl+Z)"
          disabled={!canUndo}
          onClick={onUndo}
        >
          <Undo2 size={17} strokeWidth={1.8} />
        </button>
        <button
          type="button"
          className="tool-btn"
          aria-label="Redo drawing action"
          data-tip="Redo (Ctrl+Y)"
          disabled={!canRedo}
          onClick={onRedo}
        >
          <Redo2 size={17} strokeWidth={1.8} />
        </button>
        <button
          type="button"
          className="tool-btn"
          aria-label="Clear all drawings"
          data-tip="Clear all drawings"
          disabled={!hasDrawings}
          onClick={onClear}
        >
          <Trash2 size={17} strokeWidth={1.8} />
        </button>
      </div>
    </nav>
  );
}
