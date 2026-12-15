/** Indicador compartilhado: sem biblioteca, sem cronômetro artificial, acessível. */
export function LoadingMark({ label = 'Carregando…' }: { label?: string }) {
  return <div className="cdr-loading" role="status" aria-live="polite">
    <span className="cdr-loading-mark" aria-hidden="true"><span /></span>
    <span className="sr-only">{label}</span>
  </div>;
}
