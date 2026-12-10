/*
 * The table family: what a page downloads only when its tree carries a table. The registry loads
 * this module through one dynamic import (lazyFamily), so everything only the table reaches lands
 * in the application's one chunk for it (ADR-0175).
 */
export { default as OrielTable } from "@/components/OrielTable.vue";
