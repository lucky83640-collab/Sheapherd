/**
 * Écrit les données embarquées dans le widget iPhone.
 * À relancer après chaque mise à jour des données ou de la formule : npm run export:widget -w @sheapherd/server
 */
import { writeFileSync } from "node:fs";
import { VigilanceGrid } from "../src/vigilance/grid.js";
import { buildWidgetData } from "../src/vigilance/widgetData.js";

const out = new URL("../../mobile/targets/widget/marseille-widget.json", import.meta.url);
const data = buildWidgetData(new VigilanceGrid());
writeFileSync(out, JSON.stringify(data) + "\n");
console.log(`${data.cells.length} cellules, ${data.quartiers.length} quartiers`);
