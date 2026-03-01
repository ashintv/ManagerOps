import type { GitCredentials } from "../../types.js";
import { GitHubService } from "../github/github.service.js";
import type { RedisService } from "../redis/redis.service.js";

// const githubService = new GitHubService();

// export const listPRsTool = {
//   name: "listPullRequests",
//   description: "List all pull requests for the repository. Expects: state (open/closed/all)",
//   func: async (input: string) => {

//     const state = input.toLowerCase();
//     const prs = await githubService.listPullRequests(state as "open" | "closed" | "all");
//     return JSON.stringify(prs, null, 2);
//   },
// };

// export const createIssueTool = {
//   name: "createIssue",
//   description: "Create a GitHub issue. Expects: {title: string, body: string} as JSON string",
//   func: async (input: string) => {
//     try {
//       const { title, body } = JSON.parse(input);
//       const issue = await githubService.createIssue(title, body);
//       return JSON.stringify(issue, null, 2);
//     } catch (err) {
//       return `Error parsing input for createIssue: ${err}`;
//     }
//   },
// };



export class ToolService {

  private githubService: GitHubService;

  constructor(githubService: GitHubService) {

    this.githubService = githubService;
  }


  LoadTools(cred: GitCredentials) {


    const createIssueTool = {
      name: "createIssue",
      description: "Create a GitHub issue. Expects: {title: string, body: string} as JSON string",
      func: async (input: string) => {
        try {
          const { title, body } = JSON.parse(input);
          const issue = await this.githubService.createIssue(cred, title, body);
          return JSON.stringify(issue, null, 2);
        } catch (err) {
          return `Error parsing input for createIssue: ${err}`;
        }
      },
    }

    const listPRsTool = {
      name: "listPullRequests",
      description: "List all pull requests for the repository. Expects: state (open/closed/all)",
      func: async (input: string) => {
        const state = input.toLowerCase();
        const prs = await this.githubService.listPullRequests(cred, state as "open" | "closed" | "all");
        return JSON.stringify(prs, null, 2);
      },
    };


    //add. more tools here







    return [createIssueTool, listPRsTool]
  }


}
