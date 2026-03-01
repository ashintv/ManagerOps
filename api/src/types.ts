export interface Credentials {
    token: string;
    repo: string;
    owner: string;
}

/** GitHub credentials stored per Slack channel in Redis */
export interface GitCredentials {
    token: string;
    owner: string;
    repo: string;
}

/** Slack credentials (bot token) stored per channel in Redis */
export interface SlackCredentials {
    token: string;
}

// Made with Bob
