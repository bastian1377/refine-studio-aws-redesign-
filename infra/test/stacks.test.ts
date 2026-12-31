import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { App } from "aws-cdk-lib"
import { Match, Template } from "aws-cdk-lib/assertions"
import { beforeAll, expect, test } from "vitest"
import { BudgetStack } from "../lib/budget-stack"
import { SiteStack } from "../lib/site-stack"

let site: Template

beforeAll(() => {
  const websiteDir = mkdtempSync(join(tmpdir(), "site-"))
  writeFileSync(join(websiteDir, "index.html"), "")
  site = Template.fromStack(new SiteStack(new App(), "Site", { websiteDir }))
})

test("no bucket is public", () => {
  const buckets = Object.values(site.findResources("AWS::S3::Bucket"))
  expect(buckets).toHaveLength(2)
  for (const { Properties } of buckets) {
    expect(Properties.PublicAccessBlockConfiguration).toEqual({
      BlockPublicAcls: true,
      BlockPublicPolicy: true,
      IgnorePublicAcls: true,
      RestrictPublicBuckets: true,
    })
  }
})

test("only the content route works without a login", () => {
  const routes = Object.values(site.findResources("AWS::ApiGatewayV2::Route")).map(({ Properties }) => Properties)
  const open = routes.filter((route) => route.AuthorizationType !== "JWT")
  expect(open.map((route) => route.RouteKey)).toEqual(["GET /api/content"])
  expect(routes.length).toBeGreaterThan(1)
})

test("the public function can only read the table", () => {
  const policies = Object.entries(site.findResources("AWS::IAM::Policy")).filter(([id]) => id.startsWith("PublicApi"))
  expect(policies).toHaveLength(1)
  const statements = policies[0][1].Properties.PolicyDocument.Statement
  expect(statements.map((statement: { Action: unknown }) => statement.Action)).toEqual(["dynamodb:Query"])
})

test("nobody can sign themselves up", () => {
  site.hasResourceProperties("AWS::Cognito::UserPool", { AdminCreateUserConfig: { AllowAdminCreateUserOnly: true } })
})

test("nothing in the stack bills by the hour", () => {
  for (const type of ["AWS::EC2::NatGateway", "AWS::EC2::Instance", "AWS::RDS::DBInstance", "AWS::WAFv2::WebACL"]) {
    site.resourceCountIs(type, 0)
  }
  site.hasResourceProperties("AWS::DynamoDB::GlobalTable", { BillingMode: "PAY_PER_REQUEST" })
})

test("folder addresses open the page inside them", () => {
  const code = readFileSync(new URL("../lib/folder-index.js", import.meta.url), "utf8")
  const rewrite = new Function("uri", `${code}; return handler({ request: { uri } }).uri`)
  expect(["/", "/admin", "/admin/", "/admin/index.txt", "/images/logo.jpg"].map((uri) => rewrite(uri))).toEqual([
    "/index.html", "/admin/index.html", "/admin/index.html", "/admin/index.txt", "/images/logo.jpg",
  ])
})

test("the site's data is deleted with the stack", () => {
  for (const type of ["AWS::S3::Bucket", "AWS::DynamoDB::GlobalTable", "AWS::Cognito::UserPool", "AWS::Logs::LogGroup"]) {
    site.allResources(type, { DeletionPolicy: "Delete" })
  }
})

test("the spending alert goes to the address given", () => {
  const budget = Template.fromStack(new BudgetStack(new App(), "Budget", { email: "owner@example.com" }))
  budget.hasResourceProperties("AWS::Budgets::Budget", {
    NotificationsWithSubscribers: Match.arrayWith([
      Match.objectLike({ Subscribers: [{ SubscriptionType: "EMAIL", Address: "owner@example.com" }] }),
    ]),
  })
})
