import express from "express";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const app = express();
const root = dirname(fileURLToPath(import.meta.url));

app.get("/healthz", (_req, res) => res.status(200).send("ok"));
app.use(express.static(root, { index: "index.html", maxAge: "1h" }));
app.get("*", (_req, res) => res.sendFile(join(root, "index.html")));

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`zuriprophecies listening on ${port}`));
