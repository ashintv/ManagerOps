import axios from "axios";
import dotenv from "dotenv";
import type { Credentials, GitCredentials } from "../../types.js";

dotenv.config();


export class GitHubService {

    private headers(token: string) {
        return {
            Authorization: `Bearer ${token}`,
            Accept: "application/vnd.github+json",
        };
    }

    // ─── Pull Requests ────────────────────────────────────────────────────────

    async listPullRequests(credentials:GitCredentials, state: "open" | "closed" | "all" = "open"): Promise<any[]> {
        const { token, repo, owner } = credentials;
        const response = await axios.get(
            `https://api.github.com/repos/${owner}/${repo}/pulls?state=${state}`,
            { headers: this.headers(token) }
        );
        return response.data;
    }

    // ─── Issues ───────────────────────────────────────────────────────────────

    async createIssue(credentials: GitCredentials, title: string, body: string): Promise<any> {
        const { token, repo, owner } = credentials;
        const response = await axios.post(
            `https://api.github.com/repos/${owner}/${repo}/issues`,
            { title, body },
            { headers: this.headers(token) }
        );
        return response.data;
    }

    async listIssues(credentials: GitCredentials, state: "open" | "closed" | "all" = "open"): Promise<any[]> {
        const { token, repo, owner } = credentials;
        const response = await axios.get(
            `https://api.github.com/repos/${owner}/${repo}/issues?state=${state}`,
            { headers: this.headers(token) }
        );
        return response.data;
    }

    // ─── Commits ──────────────────────────────────────────────────────────────

    async listCommits(credentials: GitCredentials, branch = "main"): Promise<any[]> {
        const { token, repo, owner } = credentials;
        const response = await axios.get(
            `https://api.github.com/repos/${owner}/${repo}/commits?sha=${branch}`,
            { headers: this.headers(token) }
        );
        return response.data;
    }

    // ─── Repo Info ────────────────────────────────────────────────────────────

    async getRepoInfo(credentials: GitCredentials): Promise<any> {
        const { token, repo, owner } = credentials;
        const response = await axios.get(
            `https://api.github.com/repos/${owner}/${repo}`,
            { headers: this.headers(token) }
        );
        return response.data;
    }
}

// Made with Bob