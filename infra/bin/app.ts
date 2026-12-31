import { App, Tags } from "aws-cdk-lib"
import { BudgetStack } from "../lib/budget-stack"
import { SiteStack } from "../lib/site-stack"

const app = new App()
// The account and Region come from the AWS profile you deploy with
const env = { account: process.env.CDK_DEFAULT_ACCOUNT, region: process.env.CDK_DEFAULT_REGION }

new BudgetStack(app, "RefineryBudget", { env, email: process.env.ALERT_EMAIL })
new SiteStack(app, "RefinerySite", { env })

Tags.of(app).add("project", "refinery-studio")
