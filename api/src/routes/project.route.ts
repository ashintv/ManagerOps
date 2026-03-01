import { Router } from "express";
import { CredentialsSchema } from "../schemas/credentias.js";


const router = Router();


router.post("/project", (req, res) => {
    const parse = CredentialsSchema.safeParse(req.body);

    if (!parse.success) {
        return res.status(400).json({ error: parse.error });
    }

    try{
        // dataload 

        // slack

        // invitation

        //  send email


    } catch (err: any) {


    }

})



export default router;