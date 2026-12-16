import { useEffect } from 'react';
import { CrApp, Head } from '../cliente';

/**
 * Termos de uso (#/termos) e Política de privacidade (#/privacidade), na mesma página com âncoras.
 * O texto final vem da revisão jurídica; a versão vigente é controlada no painel (Configurações).
 */
export function Termos({ secao = 'uso' }: { secao?: 'uso' | 'privacidade' | 'cancelamento' }) {
  useEffect(() => {
    if (secao !== 'uso') document.getElementById(secao)?.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [secao]);
  const h3 = { fontSize: 16, marginTop: 16 } as const;
  return (
    <CrApp>
      <Head title={secao === 'privacidade' ? 'Privacidade' : secao === 'cancelamento' ? 'Cancelamento' : 'Termos de uso'} back="#/" lifted />
      <article className="cr-scroll lift">
      <div className="cr-card sombra cr-pad prose" style={{ fontSize: 15, lineHeight: 1.5 }}>
      <p className="cr-alert">Versão em revisão jurídica. O texto definitivo será publicado antes do lançamento.</p>
      <section id="uso" aria-labelledby="uso-t">
        <h2 id="uso-t" className="cr-title" style={{ margin: '12px 0' }}>Termos de Uso</h2>
        <h3 className="cr-title" style={h3}>Resumo</h3>
        <ul>
          <li>O Clube do Rolê dá acesso a benefícios oferecidos por estabelecimentos parceiros durante a edição contratada, na cidade escolhida.</li>
          <li>O acesso é pessoal, para maiores de 18 anos. Só o titular gera cupons; o acompanhante aproveita quando a regra do benefício permitir.</li>
          <li>Cada benefício tem regras, dias, horários e limite de usos próprios, mostrados no app antes do uso. O desconto é concedido pelo parceiro.</li>
          <li>Pagamento pelo Asaas (Pix ou cartão).</li>
        </ul>
        <h3 id="cancelamento" className="cr-title" style={{ ...h3, scrollMarginTop: 16 }}>Cancelamento e reembolso</h3>
        <ul>
          <li>Você pode cancelar em até 7 dias da compra, pela própria conta (direito de arrependimento).</li>
          <li>Se ainda não usou nenhum cupom, o valor volta integralmente e de forma automática. Se já usou, a equipe analisa o pedido e responde por e-mail.</li>
        </ul>
      </section>
      <section id="privacidade" aria-labelledby="priv-t" style={{ scrollMarginTop: 16 }}>
        <h2 id="priv-t" className="cr-title" style={{ margin: '20px 0 12px' }}>Política de Privacidade</h2>
        <h3 className="cr-title" style={h3}>Resumo</h3>
        <ul>
          <li>Dados tratados: nome, e-mail, histórico de compras e de uso dos cupons e respostas da pesquisa de satisfação (opcional), para prestar o serviço, prevenir fraude e cumprir obrigações legais. CPF e dados de cartão ficam com o Asaas.</li>
          <li>Lista "Avise-me": guardamos só o e-mail, para um único aviso de que as vendas abriram. Depois do aviso, o e-mail é apagado.</li>
          <li>Interesse em ser parceiro: os dados de contato do estabelecimento são usados só para conversar sobre a parceria e podem ser apagados a pedido.</li>
          <li>Você pode pedir acesso, correção ou exclusão dos seus dados pelo e-mail de contato do clube.</li>
        </ul>
      </section>
      </div>
      </article>
    </CrApp>
  );
}
