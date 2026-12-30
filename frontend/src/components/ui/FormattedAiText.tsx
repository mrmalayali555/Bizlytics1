import type { ReactNode } from 'react';

interface FormattedAiTextProps {
  text?: unknown;
  compact?: boolean;
  className?: string;
}

function coerceDisplayText(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (Array.isArray(val)) return val.map(coerceDisplayText).filter(Boolean).join('\n- ');
  if (typeof val === 'object') {
    return Object.entries(val as Record<string, unknown>)
      .map(([k, v]) => {
        const inner = coerceDisplayText(v);
        if (!inner) return '';
        const label = k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ');
        return `**${label}:** ${inner}`;
      })
      .filter(Boolean)
      .join(' · ');
  }
  return String(val);
}

/**
 * Renders inline Markdown tokens (`**bold**`, `__bold__`, `*italic*`, `` `code` ``)
 * safely into React elements with zero external dependencies or raw HTML injection.
 */
function renderInline(line: string): ReactNode[] {
  const tokens: ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\*[^*\n]+\*)/g;
  let lastIdx = 0;
  let key = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(line)) !== null) {
    if (match.index > lastIdx) {
      tokens.push(line.slice(lastIdx, match.index));
    }
    const raw = match[0];
    if ((raw.startsWith('**') && raw.endsWith('**')) || (raw.startsWith('__') && raw.endsWith('__'))) {
      tokens.push(
        <strong key={key++} className="font-semibold text-on-surface">
          {raw.slice(2, -2)}
        </strong>
      );
    } else if (raw.startsWith('`') && raw.endsWith('`')) {
      tokens.push(
        <code
          key={key++}
          className="rounded bg-surface-subtle px-1.5 py-0.5 font-mono text-[11px] font-medium text-primary"
        >
          {raw.slice(1, -1)}
        </code>
      );
    } else if (raw.startsWith('*') && raw.endsWith('*')) {
      tokens.push(
        <em key={key++} className="italic text-on-surface">
          {raw.slice(1, -1)}
        </em>
      );
    }
    lastIdx = regex.lastIndex;
  }

  if (lastIdx < line.length) {
    tokens.push(line.slice(lastIdx));
  }
  return tokens.length > 0 ? tokens : [line];
}

function isTableSeparator(line: string): boolean {
  return /^\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{0,}:?\s*\|?$/.test(line.trim());
}

function splitTableCells(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((c) => c.trim());
}

/**
 * Clean, zero-dependency Markdown renderer tailored for AI BI analyst responses
 * (`###` headings, `**bold**`, numbered insight steps, bullet points, quotes, and tables).
 */
export function FormattedAiText({ text, compact = false, className = '' }: FormattedAiTextProps) {
  const safeText = coerceDisplayText(text);
  if (!safeText || !safeText.trim()) return null;

  const lines = safeText.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  const textSize = compact ? 'text-[12px]' : 'text-[13px]';
  let key = 0;
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const line = rawLine.trim();

    if (!line) {
      i++;
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) {
      blocks.push(<hr key={key++} className="border-border/70 my-1.5" />);
      i++;
      continue;
    }

    // Code block (``` ... ```)
    if (line.startsWith('```')) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length && lines[i].trim().startsWith('```')) i++;
      blocks.push(
        <pre
          key={key++}
          className="overflow-x-auto rounded-lg border border-border bg-surface p-2.5 font-mono text-[11px] leading-relaxed text-on-surface"
        >
          {codeLines.join('\n')}
        </pre>
      );
      continue;
    }

    // Markdown table
    if (line.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableCells(line);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|')) {
        bodyRows.push(splitTableCells(lines[i]));
        i++;
      }
      blocks.push(
        <div key={key++} className="overflow-x-auto rounded-lg border border-border bg-surface/50">
          <table className="w-full border-collapse text-left text-[11px]">
            <thead className="border-b border-border bg-surface-subtle">
              <tr>
                {headers.map((h, hi) => (
                  <th key={hi} className="px-2.5 py-1.5 font-semibold text-primary whitespace-nowrap">
                    {renderInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border bg-white">
              {bodyRows.map((row, ri) => (
                <tr key={ri}>
                  {row.map((cell, ci) => (
                    <td key={ci} className="px-2.5 py-1.5 text-on-surface tabular-nums">
                      {renderInline(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Headings (#, ##, ###, ####)
    const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const content = headingMatch[2].replace(/\*\*$/, '').trim();
      blocks.push(
        <h4
          key={key++}
          className={`font-bold text-primary tracking-tight ${
            level <= 2
              ? 'text-[14px] border-b border-border/60 pb-1 pt-1'
              : 'text-[13px] pt-1'
          }`}
        >
          {renderInline(content)}
        </h4>
      );
      i++;
      continue;
    }

    // Standalone bold title line (e.g. "**Sales Comparison: ...**" or "**Key Observations:**")
    const soloBoldMatch = line.match(/^\*\*([^*]{2,90})\*\*:?$/);
    if (soloBoldMatch) {
      const isSection = soloBoldMatch[1].endsWith(':') || line.endsWith(':');
      blocks.push(
        <p
          key={key++}
          className={`font-bold text-primary ${
            isSection ? 'text-[12px] uppercase tracking-wide pt-1 text-text-secondary' : 'text-[13.5px] pt-0.5'
          }`}
        >
          {soloBoldMatch[1].replace(/:$/, '')}
        </p>
      );
      i++;
      continue;
    }

    // Blockquote (> ...)
    if (line.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push(
        <blockquote
          key={key++}
          className={`rounded-r-lg border-l-2 border-accent bg-surface px-3 py-1.5 ${textSize} leading-relaxed text-on-surface-subtle`}
        >
          {renderInline(quoteLines.join(' '))}
        </blockquote>
      );
      continue;
    }

    // Numbered list (1. ..., 2. ...)
    if (/^\d+[.)]\s+/.test(line)) {
      const items: Array<{ num: string; content: string }> = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
        const m = lines[i].trim().match(/^(\d+)[.)]\s+(.+)$/);
        if (m) items.push({ num: m[1], content: m[2] });
        i++;
      }
      blocks.push(
        <ol key={key++} className="space-y-2 pt-0.5">
          {items.map((item, idx) => (
            <li key={idx} className={`flex items-start gap-2.5 ${textSize} leading-relaxed text-on-surface`}>
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[10px] font-bold text-accent tabular-nums">
                {item.num}
              </span>
              <span className="min-w-0 flex-1">{renderInline(item.content)}</span>
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Unordered bullet list (- ..., * ..., • ...)
    if (/^[-*•]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
        i++;
      }
      blocks.push(
        <ul key={key++} className="space-y-1.5 pl-0.5">
          {items.map((item, idx) => (
            <li key={idx} className={`flex items-start gap-2 ${textSize} leading-relaxed text-on-surface`}>
              <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />
              <span className="min-w-0 flex-1">{renderInline(item)}</span>
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Regular paragraph (group adjacent non-special lines cleanly)
    const paraLines: string[] = [line];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^(#{1,4}\s+|```|>|[-*•]\s+|\d+[.)]\s+|(-{3,}|\*{3,}|_{3,})$|\*\*[^*]{2,90}\*\*:?$)/.test(
        lines[i].trim()
      )
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    blocks.push(
      <div key={key++} className={`space-y-1 ${textSize} leading-relaxed text-on-surface`}>
        {paraLines.map((pl, pi) => (
          <p key={pi}>{renderInline(pl)}</p>
        ))}
      </div>
    );
  }

  return <div className={`space-y-2.5 ${className}`}>{blocks}</div>;
}
