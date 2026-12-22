import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import CheckoutBadge from "./CheckoutBadge";

const answer = (body?: object) => jest.fn().mockResolvedValue({ ok: Boolean(body), json: async () => body });

describe("CheckoutBadge", () => {
  it("shows the branch and commit being served", async () => {
    global.fetch = answer({ branch: "feat/175", commit: "abc1234", commitsBehindMain: 0 });
    render(<CheckoutBadge />);
    expect(await screen.findByText("feat/175 @ abc1234")).toBeTruthy();
  });

  it("says how far behind main the checkout is", async () => {
    global.fetch = answer({ branch: "main", commit: "abc1234", commitsBehindMain: 53 });
    render(<CheckoutBadge />);
    expect(await screen.findByText("main @ abc1234 · 53 behind main")).toBeTruthy();
  });

  it("follows a branch switch when the window gets the focus back", async () => {
    global.fetch = answer({ branch: "main", commit: "abc1234", commitsBehindMain: 0 });
    render(<CheckoutBadge />);
    await screen.findByText("main @ abc1234");
    global.fetch = answer({ branch: "feat/175", commit: "def5678", commitsBehindMain: 0 });
    fireEvent.focus(window);
    expect(await screen.findByText("feat/175 @ def5678")).toBeTruthy();
  });

  it("shows nothing when the checkout is unknown", async () => {
    global.fetch = answer();
    const { container } = render(<CheckoutBadge />);
    await waitFor(() => expect(global.fetch).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });
});
