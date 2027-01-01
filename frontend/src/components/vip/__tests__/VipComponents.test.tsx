import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { VipConvoyBadge } from "@/components/vip/VipConvoyBadge";
import { VipFeedbackCard } from "@/components/vip/VipFeedbackCard";
import { Provider } from "react-redux";
import { store } from "@/store/store";

describe("VIP pilot components", () => {
  it("renders convoy badge for LEAD and ESCORT and nothing for NONE", () => {
    const { rerender, container } = render(<VipConvoyBadge role="NONE" />);
    expect(container.textContent).toBe("");

    rerender(<VipConvoyBadge role="LEAD" />);
    expect(screen.getByText(/Convoy Lead/i)).toBeInTheDocument();

    rerender(<VipConvoyBadge role="ESCORT" />);
    expect(screen.getByText(/Convoy Escort/i)).toBeInTheDocument();
  });

  it("renders star rating controls in VipFeedbackCard", () => {
    render(
      <Provider store={store}>
        <VipFeedbackCard assignmentId={1} usedFuelStop={true} />
      </Provider>,
    );
    expect(screen.getByText("Route Realism")).toBeInTheDocument();
    expect(screen.getByText("Briefing Quality")).toBeInTheDocument();
    expect(screen.getByText("Fuel-Stop Fit")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Send Feedback/i })).toBeInTheDocument();
  });
});
