"use client";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useTranslations } from "next-intl";
import { Button } from "@shop/ui/components/button";
import { Input } from "@shop/ui/components/input";

export default function Login() {
  const t = useTranslations("auth");
  const router = useRouter();
  const [signup, setSignup] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    try {
      await api(`/auth/${signup ? "sign-up" : "sign-in"}/email`, { method: "POST", body: JSON.stringify(signup ? { ...f, name: f.email } : f) });
      router.push("/");
    } catch (err) {
      setError((err as Error).message);
    }
  }
  return (
    <form onSubmit={submit} className="flex max-w-sm flex-col gap-3">
      <h1 className="text-2xl font-bold">{signup ? t("signUp") : t("signIn")}</h1>
      <Input name="email" type="email" placeholder={t("email")} aria-label={t("email")} required />
      <Input name="password" type="password" placeholder={t("password")} aria-label={t("password")} minLength={10} required />
      <Button>{signup ? t("signUp") : t("signIn")}</Button>
      <Button type="button" variant="link" onClick={() => setSignup(!signup)}>{signup ? t("haveAccount") : t("signUp")}</Button>
      <p role="alert">{error}</p>
    </form>
  );
}
