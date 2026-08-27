/**
 * useFreighterSign
 * ────────────────
 * Custom hook for signing Stellar transactions via the Freighter browser
 * extension.
 *
 * Error categories
 * ─────────────────
 * WALLET_DISCONNECTED – Extension is installed but not connected / approved.
 * WRONG_NETWORK       – Wallet's current network doesn't match expectedNetwork.
 *                       The mismatch is detected BEFORE the Freighter popup
 *                       opens so the user gets an actionable message without a
 *                       confusing popup failure.
 * USER_REJECTED       – User explicitly dismissed / declined the signing popup.
 * SIGN_FAILED         – Any other signing error returned by the API.
 *
 * State machine
 * ──────────────
 *   idle  →  pending  →  success
 *                    ↘  error  →  idle  (via retry())
 *
 * On every non-success path, signedXdr is guaranteed to be null so no stale
 * transaction state leaks to callers.
 */

import { useCallback, useState } from "react";
import {
  isConnected,
  getNetwork,
  signTransaction,
} from "@stellar/freighter-api";

// ── Error types ──────────────────────────────────────────────────────────────

export type SignErrorCode =
  | "WALLET_DISCONNECTED"
  | "WRONG_NETWORK"
  | "USER_REJECTED"
  | "SIGN_FAILED";

export interface SignError {
  code: SignErrorCode;
  message: string;
}

// ── Hook state ───────────────────────────────────────────────────────────────

export type SignState = "idle" | "pending" | "success" | "error";

export interface UseFreighterSignResult {
  /** Current state of the signing operation. */
  state: SignState;
  /** Populated on success; strictly null on any failure path. */
  signedXdr: string | null;
  /** Populated on error; null otherwise. */
  error: SignError | null;
  /**
   * Initiate signing.
   *
   * @param xdr             Base-64 encoded transaction envelope XDR.
   * @param expectedNetwork The network this transaction targets ("TESTNET" |
   *                        "PUBLIC").  The hook will reject before prompting
   *                        Freighter if the wallet's current network differs.
   */
  sign: (xdr: string, expectedNetwork: string) => Promise<void>;
  /**
   * Reset error state back to idle so the caller can retry cleanly.
   * Calling retry() while pending is a no-op.
   */
  retry: () => void;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Returns true if the error message indicates the user explicitly rejected. */
function isUserRejection(msg: string): boolean {
  return /declined|rejected|denied|cancel/i.test(msg);
}

function makeError(code: SignErrorCode, message: string): SignError {
  return { code, message };
}

// ── Hook ─────────────────────────────────────────────────────────────────────

export function useFreighterSign(): UseFreighterSignResult {
  const [state, setState] = useState<SignState>("idle");
  const [signedXdr, setSignedXdr] = useState<string | null>(null);
  const [error, setError] = useState<SignError | null>(null);

  const sign = useCallback(
    async (xdr: string, expectedNetwork: string): Promise<void> => {
      // Guard: do not start a new sign while one is already in flight.
      if (state === "pending") return;

      // Reset previous results before each attempt.
      setState("pending");
      setSignedXdr(null);
      setError(null);

      try {
        // ── Step 1: Verify extension is connected ────────────────────────
        const connResult = await isConnected();
        if (!connResult.isConnected) {
          throw makeError(
            "WALLET_DISCONNECTED",
            "Your wallet is disconnected. Reconnect Freighter and try again.",
          );
        }

        // ── Step 2: Pre-prompt network guard ─────────────────────────────
        const netResult = await getNetwork();
        if (netResult.error) {
          throw makeError(
            "WALLET_DISCONNECTED",
            "Could not read wallet network. Reconnect Freighter and try again.",
          );
        }

        const actualNetwork = netResult.network;
        if (
          actualNetwork.toUpperCase() !== expectedNetwork.toUpperCase()
        ) {
          throw makeError(
            "WRONG_NETWORK",
            `Your wallet is on ${actualNetwork}, but this app requires ${expectedNetwork}. ` +
              `Switch networks in Freighter and try again.`,
          );
        }

        // ── Step 3: Request signature ─────────────────────────────────────
        const signResult = await signTransaction(xdr, {
          network: expectedNetwork,
        });

        if (signResult.error) {
          const errMsg =
            typeof signResult.error === "string"
              ? signResult.error
              : String(signResult.error);

          if (isUserRejection(errMsg)) {
            throw makeError(
              "USER_REJECTED",
              "You rejected the signing request. Click Sign to try again.",
            );
          }

          throw makeError("SIGN_FAILED", `Signing failed: ${errMsg}.`);
        }

        if (!signResult.signedTxXdr) {
          throw makeError(
            "SIGN_FAILED",
            "No signed transaction was returned. Please try again.",
          );
        }

        // ── Success ───────────────────────────────────────────────────────
        setSignedXdr(signResult.signedTxXdr);
        setState("success");
      } catch (caught) {
        // Normalise: caught is either our SignError or an unexpected JS Error.
        const signError: SignError =
          caught !== null &&
          typeof caught === "object" &&
          "code" in (caught as object) &&
          "message" in (caught as object)
            ? (caught as SignError)
            : makeError(
                "SIGN_FAILED",
                caught instanceof Error
                  ? `Signing failed: ${caught.message}.`
                  : "An unexpected error occurred. Please try again.",
              );

        // Guarantee no stale XDR leaks on any failure path.
        setSignedXdr(null);
        setError(signError);
        setState("error");
      }
    },
    [state],
  );

  const retry = useCallback(() => {
    if (state === "pending") return;
    setSignedXdr(null);
    setError(null);
    setState("idle");
  }, [state]);

  return { state, signedXdr, error, sign, retry };
}
