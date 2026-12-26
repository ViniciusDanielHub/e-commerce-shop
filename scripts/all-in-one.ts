/** Sobe todos os serviços num processo, sem Kafka. Só para desenvolvimento e teste de fumaça. */
process.env.KAFKA_BROKERS = "memory";
delete process.env.PORT;
for (const s of ["identity", "catalog", "shipping", "cart", "order", "inventory", "payment", "notification", "search", "recommendation", "analytics", "gateway"])
  await import(`../services/${s}/src/main.ts`);
export {};
