import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const panel = readFileSync(fileURLToPath(new URL('../../web/src/components/ActiveTeamPanel.jsx', import.meta.url)), 'utf8');

// Marca un "$" extra antes de formatUsd: "$${" en cualquier línea, o "${formatUsd(" fuera de una plantilla (sin backtick).
// Las líneas de costo con plantilla ("Costo estimado: ${formatUsd(...)}") son válidas.
export function hasDoubleDollar(source) {
  return source.split('\n').some(line =>
    line.includes('$${') || (/\$\{\s*formatUsd\(/.test(line) && !line.includes('`')),
  );
}

describe('ActiveTeamPanel: formato de costos', () => {
  it('no antepone "$" a formatUsd: esa función ya escribe la unidad', () => {
    // Evita mostrar "$0.5000 USD" en el total o en las tarjetas de proveedor.
    expect(hasDoubleDollar(panel)).toBe(false);
  });

  it('la guarda marca el total con "$" extra y no marca la plantilla válida', () => {
    expect(hasDoubleDollar('<strong>${formatUsd(effectiveUsage?.costUsd ?? 0)}</strong>')).toBe(true);
    expect(hasDoubleDollar('<p>{x ? `Costo estimado: ${formatUsd(v)}` : "n"}</p>')).toBe(false);
    expect(hasDoubleDollar('<p>Costo: $${formatUsd(v)}</p>')).toBe(true);
  });
});
