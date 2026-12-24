import "./styles.css";
import "./styles/spec-shell.css";
import "./styles/spec-vfx.css";
import "./styles/spec-tactical.css";
import "./styles/spec-restrictions.css";
import "./styles/spec-readability.css";
import "./styles/spec-balance.css";
import "./styles/spec-materiality.css";
import "./styles/spec-atmosphere.css";
import "./styles/spec-rituals.css";
import "./styles/spec-typography.css";
import "./styles/spec-mobile.css";
import "./styles/spec-touch.css";
import "./styles/spec-feel.css";
import "./styles/spec-feel-canvas.css";
import "./styles/spec-living-cards.css";
import "./styles/spec-parallax.css";
import "./styles/dream-place.css";
import "./styles/tutorial.css";
import "./styles/expansion.css";
import "./styles/card-tooltip.css";
import "./styles/turn-order.css";
import "./styles/phone-board.css";
import "./styles/campaign.css";
import { App } from "./ui/app";

// The town and three.js are only touched when somebody opens the campaign.
new App({
  createTown: async (options) => {
    const { createTownStage } = await import("./ui/campaign/town/stage");
    return createTownStage(options);
  },
});
