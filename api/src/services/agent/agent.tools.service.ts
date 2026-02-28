import { GitHubService } from "../github/github.service.js";

const githubService = new GitHubService();

export const listPRsTool = {
  name: "listPullRequests",
  description: "List all pull requests for the repository. Expects: state (open/closed/all)",
  func: async (input: string) => {
    
    const state = input.toLowerCase();
    const prs = await githubService.listPullRequests(state as "open" | "closed" | "all");
    return JSON.stringify(prs, null, 2);
  },
};

export const createIssueTool = {
  name: "createIssue",
  description: "Create a GitHub issue. Expects: {title: string, body: string} as JSON string",
  func: async (input: string) => {
    try {
      const { title, body } = JSON.parse(input);
      const issue = await githubService.createIssue(title, body);
      return JSON.stringify(issue, null, 2);
    } catch (err) {
      return `Error parsing input for createIssue: ${err}`;
    }
  },
};