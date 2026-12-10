import { CrApp, Head } from '../cliente';

/** Página dos termos. O texto final vem da revisão jurídica; a versão vigente é controlada no painel (Configurações). */
export function Termos() {
  return (
    <CrApp>
      <Head title="Termos e privacidade" back="#/" lifted />
      <article className="cr-scroll lift">
      <div className="cr-card sombra cr-pad prose" style={{ fontSize: 15, lineHeight: 1.5 }}>
      <h2 className="cr-title" style={{ marginBottom: 12 }}>Termos de Uso e Política de Privacidade</h2>
      <p className="cr-alert">Versão em revisão jurídica. O texto definitivo será publicado antes do lançamento.</p>
      <h3 className="cr-title" style={{ fontSize: 16, marginTop: 16 }}>Resumo</h3>
      <ul>
        <li>O Clube do Rolê dá acesso a benefícios oferecidos por estabelecimentos parceiros durante a edição contratada, na cidade escolhida.</li>
        <li>O acesso é pessoal, para maiores de 18 anos. Só o titular gera cupons; o acompanhante aproveita quando a regra do benefício permitir.</li>
        <li>Cada benefício tem regras, dias, horários e limite de usos próprios, mostrados no app antes do uso. O desconto é concedido pelo parceiro.</li>
        <li>Pagamento pelo Asaas (Pix ou cartão). Arrependimento: cancelamento com reembolso integral em até 7 dias da compra.</li>
        <li>Dados tratados: nome, e-mail, histórico de compras e de uso dos cupons, para prestar o serviço, prevenir fraude e cumprir obrigações legais. CPF e dados de cartão ficam com o Asaas.</li>
        <li>Você pode pedir acesso, correção ou exclusão dos seus dados pelo e-mail de contato do clube.</li>
      </ul>
      </div>
      </article>
    </CrApp>
  );
}
