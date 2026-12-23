import { migrate } from "../src/db.ts";
import { addSamples } from "../src/lib/samples.ts";

await migrate();
console.log(`${await addSamples()} sample articles added.`);
