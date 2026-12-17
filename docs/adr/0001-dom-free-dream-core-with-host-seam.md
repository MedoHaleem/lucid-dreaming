# DOM-free Dream core with a host seam

Game rules and the browser were originally interleaved in one HTML file, so a turn could only run by mutating the DOM and waiting on animations. The rules now live in a DOM-free `Dream` module and communicate through one `DreamHost` interface: `choose` returns player decisions and `present` reports outcomes for rendering. The browser implements that interface in `BrowserHost`, while tests and tools use `HeadlessHost`; two adapters make the seam real and keep the game's interface the test surface.

**Consequences**: `src/game` must not import from `src/ui`, read the DOM, use timers directly, or carry element references on card records. The board reads `Dream.snapshot` and owns view-only state such as DOM nodes, spotlights, highlights, and captions.
