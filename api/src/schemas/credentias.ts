import { z } from "zod";


export const gitCredentials = z.object({
    token: z.string().min(10),
    repo: z.string().min(4),
    owner: z.string().min(3),

})

export const member = z.object({
    slackName: z.string().min(3),
    slackId: z.string().min(3),
    role: z.string().min(3),
    skill: z.string().min(3),
    experiance: z.string().min(3),
    specalizations: z.string().min(3),
})

export const meta = z.object({
    description: z.string().min(3),
    title: z.string().min(3),
    owner: z.string().min(3),
    members: z.array(z.string())

})

export const CredentialsSchema = z.object({
    git: gitCredentials,
    members: z.array(member),
    meta: meta,
    data: z.url()
})


export const CredentialsSchemaStored = z.object({
    git: gitCredentials,
    members: z.array(member),
    invited: z.array(z.string()),
    joined: z.array(z.string()),
    meta: meta,
    data: z.url()
})


export type ProjectSchemaStore = z.infer<typeof CredentialsSchemaStored>