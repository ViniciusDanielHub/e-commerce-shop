/** Roda no sandbox determinístico: só repassa o cabeçalho de trace do workflow para as atividades. */
import type { WorkflowInterceptorsFactory } from "@temporalio/workflow";

export const TRACE_HEADER = "traceparent";

export const interceptors: WorkflowInterceptorsFactory = () => {
  let trace: Record<string, any> = {};
  return {
    inbound: [{
      execute(input, next) {
        const header = input.headers[TRACE_HEADER];
        if (header) trace = { [TRACE_HEADER]: header };
        return next(input);
      },
    }],
    outbound: [{
      scheduleActivity: (input, next) => next({ ...input, headers: { ...input.headers, ...trace } }),
    }],
  };
};
