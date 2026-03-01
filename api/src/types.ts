
export interface GitCredentials {
    token: string;
    repo: string;
    owner: string;
}

// delete this later
type TODO = any;

export interface Credentials {
    git: GitCredentials
    meta: TODO
}