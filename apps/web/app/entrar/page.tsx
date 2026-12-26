"use client";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";

export default function Login() {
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
      <h1 className="text-2xl font-bold">{signup ? "Criar conta" : "Entrar"}</h1>
      <input name="email" type="email" placeholder="E-mail" required />
      <input name="password" type="password" placeholder="Senha (mínimo 10)" minLength={10} required />
      <button className="primary">{signup ? "Criar conta" : "Entrar"}</button>
      <button type="button" className="underline" onClick={() => setSignup(!signup)}>{signup ? "Já tenho conta" : "Criar conta"}</button>
      <p role="alert">{error}</p>
    </form>
  );
}
