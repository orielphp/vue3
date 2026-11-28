/**
 * Chart.js and the colour helper v5 darkens outlines with, behind one on-demand import: two
 * imports of the two subpaths become separate host chunks, and a chart waits one round trip more.
 */
export * from "chart.js";
export { color } from "chart.js/helpers";
