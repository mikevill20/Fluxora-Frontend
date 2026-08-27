/**
 * useFreighterSign – Unit Tests
 * ──────────────────────────────
 * Tests cover all failure modes, the success path, retry behaviour, and the
 * "no stale transaction state" guarantee required by issue #1397.
 *
 * Strategy
 * ─────────
 * @stellar/freighter-api is vi.mock()'d so no real extension is needed.
 * Each test configures the three stubs (isConnected, getNetwork,
 * signTransaction) to exercise exactly one failure / success branch.
 */

import { renderHook, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, type Mock } from "vitest";
import * as FreighterAPI from "@stellar/freighter-api";
import { useFreighterSign } from "./useFreighterSign";

// ── Module mock ───────────────────────────────────────────────────────────────
vi.mock("@stellar/freighter-api", () => ({
  isConnected: vi.fn(),
  getNetwork: vi.fn(),
  signTransaction: vi.fn(),
}));

const mockIsConnected = FreighterAPI.isConnected as Mock;
const mockGetNetwork = FreighterAPI.getNetwork as Mock;
const mockSignTransaction = FreighterAPI.signTransaction as Mock;

/** Helpers to set up happy-path defaults per-test. */
function setConnected(connected = true) {
  mockIsConnected.mockResolvedValue({ isConnected: connected });
}

function setNetwork(network = "TESTNET", error?: string) {
  mockGetNetwork.mockResolvedValue(
    error ? { error, network: "" } : { error: undefined, network },
  );
}

function setSignResult(signedTxXdr: string | null, error?: string) {
  mockSignTransaction.mockResolvedValue(
    error
      ? { error, signedTxXdr: null }
      : { error: undefined, signedTxXdr },
  );
}

const DUMMY_XDR = "AAAAAAAAAA==";
const EXPECTED_NETWORK = "TESTNET";

// ── Setup ─────────────────────────────────────────────────────────────────────
beforeEach(() => {
  vi.clearAllMocks();
});

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("useFreighterSign", () => {
  // ── Initial state ──────────────────────────────────────────────────────────

  it("starts in idle state with no signed XDR and no error", () => {
    const { result } = renderHook(() => useFreighterSign());
    expect(result.current.state).toBe("idle");
    expect(result.current.signedXdr).toBeNull();
    expect(result.current.error).toBeNull();
  });

  // ── WALLET_DISCONNECTED ────────────────────────────────────────────────────

  it("produces WALLET_DISCONNECTED error when extension is not connected", async () => {
    setConnected(false);

    const { result } = renderHook(() => useFreighterSign());

    await act(async () => {
      await result.current.sign(DUMMY_XDR, EXPECTED_NETWORK);
    });

    expect(result.current.state).toBe("error");
    expect(result.current.error?.code).toBe("WALLET_DISCONNECTED");
    expect(result.current.error?.message).toMatch(/disconnected/i);
    // No stale XDR must remain.
    expect(result.current.signedXdr).toBeNull();
  });

  it("produces WALLET_DISCONNECTED error when getNetwork returns an error", async () => {
    setConnected(true);
    setNetwork("", "Network unavailable");

    const { result } = renderHook(() => useFreighterSign());

    await act(async () => {
      await result.current.sign(DUMMY_XDR, EXPECTED_NETWORK);
    });

    expect(result.current.state).toBe("error");
    expect(result.current.error?.code).toBe("WALLET_DISCONNECTED");
    expect(result.current.signedXdr).toBeNull();
  });

  // ── WRONG_NETWORK ──────────────────────────────────────────────────────────

  it("produces WRONG_NETWORK error when wallet is on a different network", async () => {
    setConnected(true);
    setNetwork("PUBLIC"); // wallet is on mainnet, app expects TESTNET

    const { result } = renderHook(() => useFreighterSign());

    await act(async () => {
      await result.current.sign(DUMMY_XDR, EXPECTED_NETWORK);
    });

    expect(result.current.state).toBe("error");
    expect(result.current.error?.code).toBe("WRONG_NETWORK");
    expect(result.current.error?.message).toMatch(/PUBLIC/);
    expect(result.current.error?.message).toMatch(/TESTNET/);
    // Network mismatch is caught pre-prompt — signTransaction must NOT be called.
    expect(mockSignTransaction).not.toHaveBeenCalled();
    // No stale XDR.
    expect(result.current.signedXdr).toBeNull();
  });

  it("is case-insensitive when comparing networks", async () => {
    setConnected(true);
    setNetwork("testnet"); // lowercase — should still match "TESTNET"
    setSignResult("signed-xdr-value");

    const { result } = renderHook(() => useFreighterSign());

    await act(async () => {
      await result.current.sign(DUMMY_XDR, EXPECTED_NETWORK);
    });

    // Should NOT treat this as a mismatch.
    expect(result.current.state).toBe("success");
    expect(result.current.signedXdr).toBe("signed-xdr-value");
  });

  // ── USER_REJECTED ──────────────────────────────────────────────────────────

  it("produces USER_REJECTED error when the user declines the Freighter popup", async () => {
    setConnected(true);
    setNetwork("TESTNET");
    setSignResult(null, "User declined access");

    const { result } = renderHook(() => useFreighterSign());

    await act(async () => {
      await result.current.sign(DUMMY_XDR, EXPECTED_NETWORK);
    });

    expect(result.current.state).toBe("error");
    expect(result.current.error?.code).toBe("USER_REJECTED");
    expect(result.current.error?.message).toMatch(/rejected/i);
    expect(result.current.signedXdr).toBeNull();
  });

  it("produces USER_REJECTED for 'rejected' error variant too", async () => {
    setConnected(true);
    setNetwork("TESTNET");
    setSignResult(null, "Transaction rejected by user");

    const { result } = renderHook(() => useFreighterSign());

    await act(async () => {
      await result.current.sign(DUMMY_XDR, EXPECTED_NETWORK);
    });

    expect(result.current.state).toBe("error");
    expect(result.current.error?.code).toBe("USER_REJECTED");
    expect(result.current.signedXdr).toBeNull();
  });

  // ── SIGN_FAILED ────────────────────────────────────────────────────────────

  it("produces SIGN_FAILED for a generic signing error", async () => {
    setConnected(true);
    setNetwork("TESTNET");
    setSignResult(null, "Unknown internal error");

    const { result } = renderHook(() => useFreighterSign());

    await act(async () => {
      await result.current.sign(DUMMY_XDR, EXPECTED_NETWORK);
    });

    expect(result.current.state).toBe("error");
    expect(result.current.error?.code).toBe("SIGN_FAILED");
    expect(result.current.error?.message).toMatch(/signing failed/i);
    expect(result.current.signedXdr).toBeNull();
  });

  it("produces SIGN_FAILED when signedTxXdr is null without an error message", async () => {
    setConnected(true);
    setNetwork("TESTNET");
    // Edge case: API returns no error but also no XDR.
    mockSignTransaction.mockResolvedValue({
      error: undefined,
      signedTxXdr: null,
    });

    const { result } = renderHook(() => useFreighterSign());

    await act(async () => {
      await result.current.sign(DUMMY_XDR, EXPECTED_NETWORK);
    });

    expect(result.current.state).toBe("error");
    expect(result.current.error?.code).toBe("SIGN_FAILED");
    expect(result.current.signedXdr).toBeNull();
  });

  // ── Success ────────────────────────────────────────────────────────────────

  it("returns signedXdr and success state on a happy-path sign", async () => {
    setConnected(true);
    setNetwork("TESTNET");
    setSignResult("AAABBBCCC==");

    const { result } = renderHook(() => useFreighterSign());

    await act(async () => {
      await result.current.sign(DUMMY_XDR, EXPECTED_NETWORK);
    });

    expect(result.current.state).toBe("success");
    expect(result.current.signedXdr).toBe("AAABBBCCC==");
    expect(result.current.error).toBeNull();
    // Verify signTransaction was called with correct args.
    expect(mockSignTransaction).toHaveBeenCalledWith(DUMMY_XDR, {
      network: EXPECTED_NETWORK,
    });
  });

  // ── Stale-state guarantee ─────────────────────────────────────────────────

  it("clears a previous signedXdr when a subsequent sign fails", async () => {
    // First call succeeds.
    setConnected(true);
    setNetwork("TESTNET");
    setSignResult("previous-signed-xdr");

    const { result } = renderHook(() => useFreighterSign());

    await act(async () => {
      await result.current.sign(DUMMY_XDR, EXPECTED_NETWORK);
    });

    expect(result.current.signedXdr).toBe("previous-signed-xdr");

    // Retry to reset state.
    act(() => result.current.retry());

    // Second call fails (user rejected).
    setSignResult(null, "User declined access");

    await act(async () => {
      await result.current.sign(DUMMY_XDR, EXPECTED_NETWORK);
    });

    // Stale XDR must NOT be present.
    expect(result.current.signedXdr).toBeNull();
    expect(result.current.state).toBe("error");
  });

  // ── Retry behaviour ────────────────────────────────────────────────────────

  it("retry() resets error state to idle so a clean retry is possible", async () => {
    setConnected(true);
    setNetwork("TESTNET");
    setSignResult(null, "User declined access");

    const { result } = renderHook(() => useFreighterSign());

    await act(async () => {
      await result.current.sign(DUMMY_XDR, EXPECTED_NETWORK);
    });

    expect(result.current.state).toBe("error");
    expect(result.current.error?.code).toBe("USER_REJECTED");

    act(() => {
      result.current.retry();
    });

    // After retry, state is clean.
    expect(result.current.state).toBe("idle");
    expect(result.current.error).toBeNull();
    expect(result.current.signedXdr).toBeNull();
  });

  it("retry() followed by a successful sign produces clean success state", async () => {
    setConnected(true);
    setNetwork("TESTNET");
    // First attempt: user rejects.
    setSignResult(null, "User declined access");

    const { result } = renderHook(() => useFreighterSign());

    await act(async () => {
      await result.current.sign(DUMMY_XDR, EXPECTED_NETWORK);
    });

    expect(result.current.error?.code).toBe("USER_REJECTED");

    // User clicks retry.
    act(() => result.current.retry());

    // Second attempt: user approves.
    setSignResult("fresh-signed-xdr");

    await act(async () => {
      await result.current.sign(DUMMY_XDR, EXPECTED_NETWORK);
    });

    expect(result.current.state).toBe("success");
    expect(result.current.signedXdr).toBe("fresh-signed-xdr");
    expect(result.current.error).toBeNull();
  });

  it("retry() is a no-op when called while pending", async () => {
    // Make sign hang indefinitely to test the pending guard.
    let resolveSign!: (v: unknown) => void;
    mockIsConnected.mockResolvedValue({ isConnected: true });
    mockGetNetwork.mockResolvedValue({ error: undefined, network: "TESTNET" });
    mockSignTransaction.mockReturnValue(
      new Promise((res) => {
        resolveSign = res;
      }),
    );

    const { result } = renderHook(() => useFreighterSign());

    // Start signing (don't await — we want it hanging).
    act(() => {
      result.current.sign(DUMMY_XDR, EXPECTED_NETWORK);
    });

    // State should be pending while the promise hangs.
    // (Micro-task queue needs to flush for isConnected/getNetwork.)
    await act(async () => {});

    // Calling retry while pending should be a no-op.
    act(() => result.current.retry());
    expect(result.current.state).toBe("pending");

    // Clean up: resolve the hanging promise to avoid dangling async.
    await act(async () => {
      resolveSign({ error: undefined, signedTxXdr: "done" });
    });
  });
});
