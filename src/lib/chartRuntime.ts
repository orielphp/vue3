/**
 * Chart.js, the colour helper v5 darkens outlines with and its deep merge, behind one on-demand import: two
 * imports of the two subpaths become separate host chunks, and a chart waits one round trip more.
 */
import * as helpers from "chart.js/helpers";

export * from "chart.js";
// Not a re-export by name: that fails a consumer's build when the optional peer is missing.
export const color = helpers.color;
export const merge = helpers.merge;
