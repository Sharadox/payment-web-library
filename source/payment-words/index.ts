import type { ScreenRefusal } from "@sharadox/interface-web-library/screen-action/type";
import type { DateFieldWords } from "@sharadox/interface-web-library/date-field/type";
import type { PaymentRefusalReason } from "@sharadox/payment-web-library/payment-refusal/type";
import type { PaymentLocale, PaymentText } from "@sharadox/payment-web-library/payment-words/type";
import type { PaymentMethod, PaymentRequestState, RefundState } from "@sharadox/payment-web-library/payment/type";

/**
 * Every word of the payment screens, in English and European Portuguese: Title Case for labels, buttons and headings
 * (Portuguese with its small words in lowercase), sentences for the rest. Nothing here names a company.
 */
export const PAYMENT_WORDS = {
  common: {
    add: { en: "Add", pt: "Adicionar" },
    cancel: { en: "Cancel", pt: "Cancelar" },
    close: { en: "Close", pt: "Fechar" },
    save: { en: "Save", pt: "Guardar" },
    done: { en: "Done.", pt: "Feito." },
    failed: { en: "That didn't work. Please try again.", pt: "Não resultou. Tente novamente." },
    loading: { en: "Loading…", pt: "A carregar…" },
    saving: { en: "Saving…", pt: "A guardar…" },
    invalidAmount: { en: "Type an amount, like 12.50.", pt: "Escreva um valor, como 12,50." },
  },
  state: {
    draft: { en: "Draft", pt: "Rascunho" },
    sent: { en: "Sent", pt: "Enviado" },
    overdue: { en: "Overdue", pt: "Em Atraso" },
    "partly-paid": { en: "Partly Paid", pt: "Pago em Parte" },
    paid: { en: "Paid", pt: "Pago" },
    canceled: { en: "Canceled", pt: "Cancelado" },
  },
  method: {
    card: { en: "Card", pt: "Cartão" },
    "mb-way": { en: "MB WAY", pt: "MB WAY" },
    multibanco: { en: "Multibanco", pt: "Multibanco" },
    "bank-transfer": { en: "Bank Transfer", pt: "Transferência Bancária" },
    cash: { en: "Cash", pt: "Numerário" },
    credit: { en: "Credit", pt: "Crédito" },
  },
  refundState: {
    pending: { en: "Refund Pending", pt: "Reembolso Pendente" },
    succeeded: { en: "Refunded", pt: "Reembolsado" },
    failed: { en: "Refund Failed", pt: "Reembolso Falhado" },
  },
  request: {
    request: { en: "Payment Request", pt: "Pedido de Pagamento" },
    requests: { en: "Payment Requests", pt: "Pedidos de Pagamento" },
    requestsText: {
      en: "Requests asking the client to pay part or all of the price, each with its due date and the ways to pay.",
      pt: "Pedidos ao cliente para pagar parte ou a totalidade do preço, cada um com a sua data-limite e as formas de pagar.",
    },
    amount: { en: "Amount", pt: "Valor" },
    paid: { en: "Paid", pt: "Pago" },
    owed: { en: "Still to Pay", pt: "Por Pagar" },
    refunded: { en: "Refunded", pt: "Reembolsado" },
    dueDate: { en: "Due By", pt: "Pagar Até" },
    share: { en: "Share", pt: "Parte" },
    pay: { en: "Pay", pt: "Pagar" },
    payWith: { en: "Pay With", pt: "Pagar Com" },
    paying: { en: "Opening the payment…", pt: "A abrir o pagamento…" },
    inProgress: { en: "Payment in Progress", pt: "Pagamento em Curso" },
    inProgressText: {
      en: "We'll mark it paid as soon as the money arrives, usually within a few days.",
      pt: "Marcamos como pago assim que o dinheiro chegar, normalmente em poucos dias.",
    },
    paidText: { en: "Thank you: this request is paid.", pt: "Obrigado: este pedido está pago." },
    noMethods: { en: "No Way to Pay Online", pt: "Sem Forma de Pagar Online" },
    noMethodsText: {
      en: "Please contact us to pay this request.",
      pt: "Contacte-nos para pagar este pedido.",
    },
    send: { en: "Mark Sent", pt: "Marcar como Enviado" },
    sent: { en: "Marked sent.", pt: "Marcado como enviado." },
    cancelRequest: { en: "Cancel Request", pt: "Cancelar Pedido" },
    keep: { en: "Keep Request", pt: "Manter Pedido" },
    canceled: { en: "Request canceled.", pt: "Pedido cancelado." },
    reason: { en: "Reason", pt: "Motivo" },
    add: { en: "Add Request", pt: "Adicionar Pedido" },
    added: { en: "Request added.", pt: "Pedido adicionado." },
    noRequests: { en: "No Payment Requests", pt: "Sem Pedidos de Pagamento" },
    noRequestsText: {
      en: "Payment requests show here once added.",
      pt: "Os pedidos de pagamento aparecem aqui depois de adicionados.",
    },
    gateStart: { en: "Unblocks the Start", pt: "Desbloqueia o Início" },
    gateDelivery: { en: "Unblocks the Delivery", pt: "Desbloqueia a Entrega" },
  },
  payment: {
    payments: { en: "Payments Received", pt: "Pagamentos Recebidos" },
    paymentsText: {
      en: "Money received, however it was paid. Each payment counts toward what is owed.",
      pt: "Dinheiro recebido, seja qual for a forma de pagamento. Cada pagamento conta para o que está em dívida.",
    },
    received: { en: "Received", pt: "Recebido" },
    method: { en: "Method", pt: "Método" },
    payer: { en: "Payer", pt: "Pagador" },
    reference: { en: "Reference", pt: "Referência" },
    unallocated: { en: "Not Placed", pt: "Por Atribuir" },
    refunded: { en: "Refunded", pt: "Reembolsado" },
    record: { en: "Record Payment", pt: "Registar Pagamento" },
    recorded: { en: "Payment recorded.", pt: "Pagamento registado." },
    request: { en: "Request", pt: "Pedido" },
    oldestFirst: { en: "Oldest Open First", pt: "Mais Antigo em Aberto Primeiro" },
    refund: { en: "Refund", pt: "Reembolsar" },
    refundTitle: { en: "Refund Payment", pt: "Reembolsar Pagamento" },
    refundedText: { en: "Refund asked for.", pt: "Reembolso pedido." },
    disputed: { en: "Disputed", pt: "Contestado" },
    noPayments: { en: "No Payments Yet", pt: "Ainda sem Pagamentos" },
    noPaymentsText: {
      en: "Payments show here once received.",
      pt: "Os pagamentos aparecem aqui depois de recebidos.",
    },
  },
  date: {
    chooseDate: { en: "Choose a Date", pt: "Escolher uma Data" },
    previousMonth: { en: "Previous Month", pt: "Mês Anterior" },
    nextMonth: { en: "Next Month", pt: "Mês Seguinte" },
  },
  refusal: {
    "payment-request-missing": { en: "That request no longer exists.", pt: "Esse pedido já não existe." },
    "payment-missing": { en: "That payment no longer exists.", pt: "Esse pagamento já não existe." },
    "refund-missing": { en: "That refund no longer exists.", pt: "Esse reembolso já não existe." },
    "checkout-missing": { en: "That payment page no longer exists.", pt: "Essa página de pagamento já não existe." },
    "amount-invalid": { en: "Type an amount above zero.", pt: "Escreva um valor acima de zero." },
    "basis-points-invalid": { en: "Type a share from 0.01% to 100%.", pt: "Escreva uma parte de 0,01% a 100%." },
    "date-invalid": {
      en: "Choose a real day (a payment can't be received in the future).",
      pt: "Escolha um dia válido (um pagamento não pode ser recebido no futuro).",
    },
    "reason-invalid": { en: "Say why, in up to 2,000 characters.", pt: "Diga porquê, em até 2000 caracteres." },
    "reference-invalid": {
      en: "Type a reference, in up to 200 characters.",
      pt: "Escreva uma referência, em até 200 caracteres.",
    },
    "number-invalid": { en: "That number can't be used.", pt: "Esse número não pode ser usado." },
    "schedule-invalid": {
      en: "The schedule's shares must add up to 100%.",
      pt: "As partes do plano têm de somar 100%.",
    },
    "method-invalid": { en: "Choose a payment method.", pt: "Escolha um método de pagamento." },
    "number-taken": { en: "Another request has that number.", pt: "Outro pedido tem esse número." },
    "payment-request-canceled": { en: "That request is canceled.", pt: "Esse pedido está cancelado." },
    "payment-request-sent": { en: "That request was sent already.", pt: "Esse pedido já foi enviado." },
    "payment-request-not-sent": {
      en: "That request isn't ready to pay yet.",
      pt: "Esse pedido ainda não pode ser pago.",
    },
    "payment-request-paid": { en: "Nothing is left to pay.", pt: "Não há nada por pagar." },
    "payment-request-allocated": {
      en: "Money is on that request: refund or move it first.",
      pt: "Há dinheiro nesse pedido: reembolse-o ou mude-o primeiro.",
    },
    "amount-below-paid": {
      en: "The amount can't be less than what is paid.",
      pt: "O valor não pode ser menor do que o pago.",
    },
    "allocation-too-large": {
      en: "That is more than the payment has or the request asks.",
      pt: "Isso é mais do que o pagamento tem ou o pedido pede.",
    },
    "refund-too-large": {
      en: "That is more than is left to refund.",
      pt: "Isso é mais do que falta reembolsar.",
    },
    "method-unavailable": {
      en: "That method can't be used for this amount.",
      pt: "Esse método não pode ser usado para este valor.",
    },
    "provider-missing": { en: "Online payments aren't set up.", pt: "Os pagamentos online não estão configurados." },
    "payer-missing": { en: "The payer can't be found.", pt: "Não encontramos quem paga." },
  } satisfies Record<PaymentRefusalReason, PaymentText>,
} as const;

/** The language tags the screens format with (money, days). */
export const PAYMENT_LOCALE_TAGS: Record<PaymentLocale, string> = { en: "en-GB", pt: "pt-PT" };

/**
 * A text in a language.
 *
 * @example
 * say(PAYMENT_WORDS.request.pay, "pt"); // "Pagar"
 */
export function say(text: PaymentText, locale: PaymentLocale): string {
  return text[locale];
}

/**
 * The words of a refusal's reason (a payment function's, or the application's own when it passes `words`), or the
 * reason itself when there are none.
 *
 * @example
 * explainPaymentRefusal({ reason: "refund-too-large" }, "en"); // "That is more than is left to refund."
 */
export function explainPaymentRefusal(
  refusal: ScreenRefusal,
  locale: PaymentLocale,
  words: Readonly<Record<string, PaymentText>> = {},
): string {
  const text = words[refusal.reason] ?? (PAYMENT_WORDS.refusal as Record<string, PaymentText>)[refusal.reason];
  return text ? text[locale] : refusal.reason;
}

/**
 * A request state's words.
 *
 * @example
 * stateWords("partly-paid", "pt"); // "Pago em Parte"
 */
export function stateWords(state: PaymentRequestState, locale: PaymentLocale): string {
  return PAYMENT_WORDS.state[state][locale];
}

/**
 * A payment method's words.
 *
 * @example
 * methodWords("bank-transfer", "en"); // "Bank Transfer"
 */
export function methodWords(method: PaymentMethod, locale: PaymentLocale): string {
  return PAYMENT_WORDS.method[method][locale];
}

/**
 * A refund state's words.
 *
 * @example
 * refundStateWords("pending", "en"); // "Refund Pending"
 */
export function refundStateWords(state: RefundState, locale: PaymentLocale): string {
  return PAYMENT_WORDS.refundState[state][locale];
}

/**
 * A day (`yyyy-mm-dd`) in words.
 *
 * @example
 * formatDay("2027-01-12", "en"); // "12 Jan 2027"
 */
export function formatDay(day: string, locale: PaymentLocale): string {
  return new Intl.DateTimeFormat(PAYMENT_LOCALE_TAGS[locale], { dateStyle: "medium", timeZone: "UTC" }).format(
    new Date(`${day}T00:00:00Z`),
  );
}

/**
 * A date field's words.
 *
 * @example
 * <DateField words={dateFieldWords("pt")} … />
 */
export function dateFieldWords(locale: PaymentLocale): DateFieldWords {
  return {
    chooseDate: say(PAYMENT_WORDS.date.chooseDate, locale),
    previousMonth: say(PAYMENT_WORDS.date.previousMonth, locale),
    nextMonth: say(PAYMENT_WORDS.date.nextMonth, locale),
  };
}
