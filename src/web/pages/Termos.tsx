/** Página dos termos. O texto final vem da revisão jurídica; a versão vigente é controlada no painel (Configurações). */
export function Termos() {
  return (
    <article className="card prose">
      <h1 className="h2">Termos de Uso e Política de Privacidade</h1>
      <p className="alert">Versão em revisão jurídica. O texto definitivo será publicado antes do lançamento.</p>
      <h2 className="h3">Resumo</h2>
      <ul>
        <li>O Clube do Rolê dá acesso a benefícios oferecidos por estabelecimentos parceiros durante a edição contratada, na cidade escolhida.</li>
        <li>O acesso é pessoal, para maiores de 18 anos. Só o titular gera cupons; o acompanhante aproveita quando a regra do benefício permitir.</li>
        <li>Cada benefício tem regras, dias, horários e limite de usos próprios, mostrados no app antes do uso. O desconto é concedido pelo parceiro.</li>
        <li>Pagamento pelo Asaas (Pix ou cartão). Arrependimento: cancelamento com reembolso integral em até 7 dias da compra.</li>
        <li>Dados tratados: nome, e-mail, histórico de compras e de uso dos cupons, para prestar o serviço, prevenir fraude e cumprir obrigações legais. CPF e dados de cartão ficam com o Asaas.</li>
        <li>Você pode pedir acesso, correção ou exclusão dos seus dados pelo e-mail de contato do clube.</li>
      </ul>
    </article>
  );
}
