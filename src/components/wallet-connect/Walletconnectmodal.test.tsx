/**
 * WalletConnectModal – Integration Tests
 * ────────────────────────────────────────
 * Tests the Freighter connection path through the modal UI.
 *
 * Covers:
 *  - Extension not found / not installed
 *  - requestAccess() rejects / returns no address
 *  - getNetwork() fails after access granted
 *  - Successful connect (connect() called, modal closes)
 *
 * All @stellar/freighter-api calls are mocked so no real extension is needed.
 */

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach, type Mock } from "vitest";
import * as FreighterAPI from "@stellar/freighter-api";
import WalletConnectModal from "./Walletconnectmodal";
import { WalletProvider } from "./Walletcontext";

// ── Module mock ───────────────────────────────────────────────────────────────
vi.mock("@stellar/freighter-api", () => ({
  isConnected: vi.fn(),
  requestAccess: vi.fn(),
  getNetwork: vi.fn(),
  getAddress: vi.fn(),
  WatchWalletChanges: vi.fn().mockImplementation(function (this: { watch: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }) {
    this.watch = vi.fn();
    this.stop = vi.fn();
  }),
}));

const mockIsConnected = FreighterAPI.isConnected as Mock;
const mockRequestAccess = FreighterAPI.requestAccess as Mock;
const mockGetNetwork = FreighterAPI.getNetwork as Mock;
const mockGetAddress = FreighterAPI.getAddress as Mock;

// ── Defaults ──────────────────────────────────────────────────────────────────
function setDefaults() {
  mockGetAddress.mockResolvedValue({ error: undefined, address: "" });
}

// ── Helper ────────────────────────────────────────────────────────────────────
function renderModal(props: { isOpen?: boolean; onClose?: () => void } = {}) {
  const onClose = props.onClose ?? vi.fn();
  const user = userEvent.setup();

  render(
    <WalletProvider>
      <WalletConnectModal isOpen={props.isOpen ?? true} onClose={onClose} />
    </WalletProvider>,
  );

  return { onClose, user };
}

// ── Setup ─────────────────────────────────────────────────────────────────────
beforeEach(() => {
  vi.clearAllMocks();
  setDefaults();
});

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("WalletConnectModal", () => {
  // ── Render ─────────────────────────────────────────────────────────────────

  it("renders the modal when isOpen is true", () => {
    mockIsConnected.mockResolvedValue({ isConnected: true });
    renderModal();
    expect(
      screen.getByRole("dialog", { name: /connect wallet/i }),
    ).toBeInTheDocument();
  });

  it("does not render when isOpen is false", () => {
    renderModal({ isOpen: false });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("calls onClose when the close button is clicked", async () => {
    mockIsConnected.mockResolvedValue({ isConnected: true });
    const { onClose, user } = renderModal();
    await user.click(screen.getByRole("button", { name: /close/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  // ── Extension not found ────────────────────────────────────────────────────

  it("shows an error when the Freighter extension is not installed", async () => {
    // isConnected returns false on every retry so waitForFreighter gives up.
    // waitForFreighter retries 5 × 300 ms = 1 500 ms, so we allow 3 000 ms.
    mockIsConnected.mockResolvedValue({ isConnected: false });

    const { user } = renderModal();
    await user.click(screen.getByRole("button", { name: /freighter/i }));

    await waitFor(
      () => {
        expect(
          screen.getByText(/freighter extension not found/i),
        ).toBeInTheDocument();
      },
      { timeout: 3000 },
    );
  });


  // ── requestAccess rejected ─────────────────────────────────────────────────

  it("shows an error when the user rejects the requestAccess popup", async () => {
    mockIsConnected.mockResolvedValue({ isConnected: true });
    mockRequestAccess.mockResolvedValue({
      error: "User declined access",
      address: null,
    });

    const { user } = renderModal();
    await user.click(screen.getByRole("button", { name: /freighter/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/user declined access/i),
      ).toBeInTheDocument();
    });
  });

  it("shows an error when requestAccess returns no address", async () => {
    mockIsConnected.mockResolvedValue({ isConnected: true });
    mockRequestAccess.mockResolvedValue({ error: undefined, address: "" });

    const { user } = renderModal();
    await user.click(screen.getByRole("button", { name: /freighter/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/no address returned/i),
      ).toBeInTheDocument();
    });
  });

  // ── Network error after access ─────────────────────────────────────────────

  it("shows an error when getNetwork fails after access is granted", async () => {
    mockIsConnected.mockResolvedValue({ isConnected: true });
    mockRequestAccess.mockResolvedValue({
      error: undefined,
      address: "GABC1234",
    });
    mockGetNetwork.mockResolvedValue({
      error: "Network unavailable",
      network: "",
    });

    const { user } = renderModal();
    await user.click(screen.getByRole("button", { name: /freighter/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/network unavailable/i),
      ).toBeInTheDocument();
    });
  });

  // ── Successful connection ──────────────────────────────────────────────────

  it("closes the modal and does not show errors on successful connection", async () => {
    mockIsConnected.mockResolvedValue({ isConnected: true });
    mockRequestAccess.mockResolvedValue({
      error: undefined,
      address: "GABC1234XYZ",
    });
    mockGetNetwork.mockResolvedValue({
      error: undefined,
      network: "TESTNET",
    });

    const { onClose, user } = renderModal();
    await user.click(screen.getByRole("button", { name: /freighter/i }));

    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  // ── Loading state ──────────────────────────────────────────────────────────

  it("shows a loading indicator while connecting", async () => {
    // Make isConnected resolve slowly.
    mockIsConnected.mockImplementation(
      () =>
        new Promise((res) =>
          setTimeout(() => res({ isConnected: true }), 200),
        ),
    );
    mockRequestAccess.mockResolvedValue({
      error: undefined,
      address: "GABC1234",
    });
    mockGetNetwork.mockResolvedValue({ error: undefined, network: "TESTNET" });

    const { user } = renderModal();
    await user.click(screen.getByRole("button", { name: /freighter/i }));

    // "Connecting…" text appears while loading (inside the Freighter button label).
    expect(screen.getByText(/Connecting…/)).toBeInTheDocument();
  });

  // ── Escape key closes modal ────────────────────────────────────────────────

  it("calls onClose when Escape key is pressed", async () => {
    mockIsConnected.mockResolvedValue({ isConnected: true });
    const { onClose, user } = renderModal();
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
