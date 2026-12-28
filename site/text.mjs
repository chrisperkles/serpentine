// The longer texts of the site: text/roads/<id>.md for a road, text/guides/<address>.md for a page of its own.
// They use a little Markdown: ## headings, paragraphs, lists, tables, [links](address) and **bold**.

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const inline = (s) => esc(s).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
const cells = (line) => line.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

export function toHtml(text) {
  return text.trim().split(/\n{2,}/).map((block) => {
    const lines = block.split('\n');
    if (block.startsWith('## ')) return `<h2>${inline(block.slice(3))}</h2>`;
    if (lines.every((l) => l.startsWith('- '))) return `<ul>${lines.map((l) => `<li>${inline(l.slice(2))}</li>`).join('')}</ul>`;
    if (lines.every((l) => /^\d+\. /.test(l))) return `<ol>${lines.map((l) => `<li>${inline(l.replace(/^\d+\. /, ''))}</li>`).join('')}</ol>`;
    if (lines.every((l) => l.startsWith('|'))) {
      const [top, ...rows] = lines.map(cells);
      return `<div class="scroll" tabindex="0"><table><thead><tr>${top.map((c) => (c ? `<th scope="col">${inline(c)}</th>` : '<td></td>')).join('')}</tr></thead><tbody>${rows.map(([first, ...rest]) => `<tr><th scope="row">${inline(first)}</th>${rest.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    }
    return `<p>${inline(lines.join(' '))}</p>`;
  }).join('\n');
}

/** The same text for agents: real Markdown tables need a line under their head. */
export const toMarkdown = (text) => text.trim().replace(/(^|\n\n)(\|.*\|)\n/g, (_, before, top) => `${before}${top}\n|${' --- |'.repeat(cells(top).length)}\n`);

/** "name: value" lines, an empty line, then the text. */
export function guide(file) {
  const at = file.indexOf('\n\n');
  const values = Object.fromEntries(file.slice(0, at).split('\n').map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1).trim()]));
  for (const k of ['title', 'description', 'clip', 'label']) if (!values[k]) throw new Error(`a guide has no ${k}`);
  return { ...values, text: file.slice(at).trim() };
}

/** Metres along the road and the gradient of every kilometre; the last one can be shorter. */
export function kilometres(coords) {
  const rad = Math.PI / 180;
  const at = [0];
  for (let i = 1; i < coords.length; i++) {
    const [lon0, lat0] = coords[i - 1];
    const [lon1, lat1] = coords[i];
    at.push(at[i - 1] + Math.hypot((lon1 - lon0) * Math.cos(((lat0 + lat1) / 2) * rad), lat1 - lat0) * rad * 6371000);
  }
  const height = (d) => {
    let i = 1;
    while (i < at.length - 1 && at[i] < d) i++;
    return coords[i - 1][2] + (coords[i][2] - coords[i - 1][2]) * Math.min(1, (d - at[i - 1]) / (at[i] - at[i - 1] || 1));
  };
  const parts = [];
  for (let from = 0; from < at.at(-1) - 1; from += 1000) {
    const to = Math.min(at.at(-1), from + 1000);
    parts.push({ from, to, low: height(from), high: height(to), grade: ((height(to) - height(from)) / (to - from)) * 100 });
  }
  return parts;
}

/** Minutes up a road at steady watts, with the numbers of the app's own physics (src/sim/physics.ts). */
export function minutes(parts, watts, mass) {
  let seconds = 0;
  for (const { from, to, low, high, grade } of parts) {
    const slope = Math.atan(grade / 100);
    const push = mass * 9.80665 * (Math.sin(slope) + 0.0045 * Math.cos(slope));
    const air = 0.5 * 1.225 * Math.exp(-(low + high) / 2 / 8400) * 0.32;
    let slow = 0;
    let fast = 60 / 3.6; // nobody rides a mountain road down faster than this on average
    for (let i = 0; i < 40; i++) {
      const v = (slow + fast) / 2;
      if ((push + air * v * v) * v < watts * 0.976) slow = v;
      else fast = v;
    }
    seconds += (to - from) / slow;
  }
  return seconds / 60;
}
