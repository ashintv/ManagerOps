import { Router } from "express";
import { GitHubService } from "../services/github/github.service.js";

const router = Router();
const githubService = new GitHubService();

router.get("/pull-requests", async (req, res) => {
  try {
    // const prs = await githubService.listPullRequests("open");
    res.json({"a": "b"});
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/issues", async (req, res) => {
  try {
    const { title, body } = req.body;
    // const issue = await githubService.createIssue(title, body);
    res.status(201).json({"status": "created"});
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
