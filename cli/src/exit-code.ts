
export type CliExitStatus = "success" | "risk" | "error";

/**
 * Exit codes:
 * 0 = successful analysis/build without blocking risks
 * 1 = risks detected or manual review required
 * 2 = invalid input or execution error
 */
export function getCliExitCode(status: CliExitStatus): number {
  switch (status) {
    case "success":
      return 0;

    case "risk":
      return 1;

    case "error":
      return 2;

    default: {
      const exhaustiveCheck: never = status;
      return exhaustiveCheck;
    }
  }
}
