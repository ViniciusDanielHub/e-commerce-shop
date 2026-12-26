"use client";
import { CardPayment, initMercadoPago } from "@mercadopago/sdk-react";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import type { Stripe } from "@stripe/stripe-js";
import { loadStripe } from "@stripe/stripe-js/pure"; // só baixa o script quando usado
import { useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@shop/ui/components/button";
import { Label } from "@shop/ui/components/label";
import { NativeSelect } from "@shop/ui/components/native-select";

export type Payment = {
  paymentToken: string;
  card?: { method: string; installments: number; issuerId?: string; docType?: string; docNumber?: string };
};
export type Config = { provider: "fake" | "stripe" | "mercadopago"; publicKey: string };
type Props = { config: Config; amountCents: number; busy: boolean; onPay: (p: Payment) => Promise<unknown> };

const stripes = new Map<string, Promise<Stripe | null>>();
export const stripeFor = (key: string) => stripes.get(key) ?? stripes.set(key, loadStripe(key)).get(key)!;
let mercadoPagoReady = false;

/** O número do cartão vai direto para o provedor; recebemos só um token. */
export function PaymentForm(props: Props) {
  const { config, amountCents } = props;
  const en = useLocale() === "en";
  if (config.provider === "stripe")
    return (
      <Elements key={amountCents} stripe={stripeFor(config.publicKey)}
        options={{ mode: "payment", amount: amountCents, currency: "brl", locale: en ? "en" : "pt-BR", paymentMethodCreation: "manual", allowedPaymentMethodTypes: ["card"] }}>
        <StripeForm {...props} />
      </Elements>
    );
  if (config.provider === "mercadopago") {
    if (!mercadoPagoReady) {
      initMercadoPago(config.publicKey, { locale: en ? "en-US" : "pt-BR" });
      mercadoPagoReady = true;
    }
    return (
      <CardPayment key={amountCents} initialization={{ amount: amountCents / 100 }}
        onSubmit={async (d) => {
          await props.onPay({
            paymentToken: d.token,
            card: {
              method: d.payment_method_id, installments: d.installments, issuerId: d.issuer_id || undefined,
              docType: d.payer.identification?.type, docNumber: d.payer.identification?.number,
            },
          });
        }}
        onError={(e) => console.error(e)} />
    );
  }
  return <FakeForm {...props} />;
}

function StripeForm({ busy, onPay }: Props) {
  const t = useTranslations("payment");
  const stripe = useStripe();
  const elements = useElements();
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!stripe || !elements || sending) return;
    setSending(true);
    setError("");
    try {
      const form = await elements.submit();
      if (form.error) return setError(form.error.message ?? t("checkCard"));
      const r = await stripe.createPaymentMethod({ elements });
      if (r.error) return setError(r.error.message ?? t("invalidCard"));
      await onPay({ paymentToken: r.paymentMethod.id });
    } finally {
      setSending(false);
    }
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <PaymentElement />
      <Button disabled={!stripe || busy || sending}>{t("pay")}</Button>
      <p role="alert">{error}</p>
    </form>
  );
}

function FakeForm({ busy, onPay }: Props) {
  const t = useTranslations("payment");
  const [token, setToken] = useState("aprovar");
  return (
    <div className="space-y-3">
      <Label>{t("test")}
        <NativeSelect value={token} onChange={(e) => setToken(e.target.value)}>
          <option value="aprovar">{t("approved")}</option>
          <option value="recusar">{t("declined")}</option>
        </NativeSelect>
      </Label>
      <Button disabled={busy} onClick={() => onPay({ paymentToken: token })}>{t("finish")}</Button>
    </div>
  );
}
