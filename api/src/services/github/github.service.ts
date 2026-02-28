import axios from "axios";
import dotenv from "dotenv";

dotenv.config();

export class GitHubService {
  private token: string;
  private owner: string;
  private repo: string;

  constructor() {
    this.token = process.env.GITHUB_TOKEN!;
    this.owner = process.env.GITHUB_USERNAME!;
    this.repo = process.env.GITHUB_REPO!;
  }

  private get headers() {
    return {
      Authorization: `Bearer ${this.token}`,
      Accept: "application/vnd.github+json",
    };
  }

  async listPullRequests(state: "open" | "closed" | "all" = "open") {
    const response = await axios.get(
      `https://api.github.com/repos/${this.owner}/${this.repo}/pulls?state=${state}`,
      { headers: this.headers }
    );
    return response.data;
  }

  async createIssue(title: string, body: string) {
    const response = await axios.post(
      `https://api.github.com/repos/${this.owner}/${this.repo}/issues`,
      { title, body },
      { headers: this.headers }
    );
    return response.data;
  }
}