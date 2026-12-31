import { Annotations, Stack, type StackProps } from "aws-cdk-lib"
import { CfnBudget } from "aws-cdk-lib/aws-budgets"
import type { Construct } from "constructs"

const MONTHLY_LIMIT_USD = 5

/**
 * Emails you when the account's monthly bill passes $1, or is forecast to pass $5.
 * It is a stack of its own so that deleting the website leaves the alert in place.
 * A budget only warns. It does not stop anything from running.
 */
export class BudgetStack extends Stack {
  constructor(scope: Construct, id: string, { email, ...props }: StackProps & { email?: string }) {
    super(scope, id, { ...props, description: "Refinery Studio: spending alert" })

    if (!email) Annotations.of(this).addWarningV2("refinery:no-email", "Set ALERT_EMAIL before deploying this stack.")
    const subscribers = [{ subscriptionType: "EMAIL", address: email ?? "set-ALERT_EMAIL@example.com" }]
    const alert = (notificationType: "ACTUAL" | "FORECASTED", percent: number) => ({
      notification: {
        notificationType,
        threshold: percent,
        thresholdType: "PERCENTAGE",
        comparisonOperator: "GREATER_THAN",
      },
      subscribers,
    })

    new CfnBudget(this, "MonthlyBudget", {
      budget: {
        budgetType: "COST",
        timeUnit: "MONTHLY",
        budgetLimit: { amount: MONTHLY_LIMIT_USD, unit: "USD" },
        // Count what usage costs before credits, or credits would hide a problem until they ran out
        costTypes: { includeCredit: false, includeRefund: false },
      },
      notificationsWithSubscribers: [alert("ACTUAL", 20), alert("FORECASTED", 100)],
    })
  }
}
