import { Icon } from './icons';
import { LOGO } from './cliente';

/**
 * Rodapé da página de vendas: convite para novos parceiros, links legais, formas de pagamento
 * e a assinatura "uma solução Tooru". Fundo asfalto, mesmo vocabulário visual da página.
 */
export function RodapeVenda({ city, instagram, maxInstallments }: { city?: string; instagram?: string | null; maxInstallments?: number }) {
  const ano = new Date().getFullYear();
  return (
    <footer className="vd-rodape" aria-label="Rodapé">
      <div className="vd-rod-in">
        <section className="vd-rod-parceiro" aria-labelledby="rod-parceiro">
          <span className="bola bg-sol" aria-hidden="true"><Icon name="store" size={26} /></span>
          <div>
            <h2 id="rod-parceiro">Tem um negócio{city ? ` em ${city}` : ''}?</h2>
            <p>Entre para o Clube do Rolê e apareça para quem está procurando onde ir. Deixe seu contato que a gente conversa.</p>
          </div>
          <a className="cr-btn vd-rod-btn" href="#/seja-parceiro">Quero ser parceiro <Icon name="right" size={18} /></a>
        </section>

        <div className="vd-rod-cols">
          <div className="vd-rod-marca">
            <img src={LOGO} alt="" width={54} height={52} />
            <div><b>Clube do Rolê</b><span>Benefícios nos melhores rolês da cidade.</span></div>
          </div>
          <nav aria-label="Institucional" className="vd-rod-links">
            <b>Institucional</b>
            <a href="#/termos">Termos de uso</a>
            <a href="#/privacidade">Política de privacidade</a>
            <a href="#/cancelamento">Cancelamento e reembolso</a>
            <a href="#/seja-parceiro">Seja parceiro</a>
            {instagram && <a href={`https://www.instagram.com/${instagram}/`} target="_blank" rel="noreferrer"><Icon name="instagram" size={16} /> @{instagram}</a>}
          </nav>
          <div className="vd-rod-pag">
            <b>Pagamento</b>
            <ul aria-label="Formas de pagamento">
              <li><Icon name="pix" size={16} /> Pix</li>
              <li><Icon name="card" size={16} /> Cartão de crédito{maxInstallments && maxInstallments > 1 ? ` em até ${maxInstallments}x` : ''}</li>
            </ul>
            <span className="vd-rod-seguro"><Icon name="shield" size={16} /> Pagamento seguro processado pelo Asaas. Nota fiscal automática.</span>
          </div>
        </div>

        <div className="vd-rod-base">
          <span>© {ano} Clube do Rolê</span>
          <span className="vd-tooru">Uma solução <img src="/marca/tooru-icone-giz.svg" alt="" width={18} height={18} /><b>TOORU</b></span>
        </div>
      </div>
    </footer>
  );
}
