# Deploying to AWS

Allow about half an hour the first time. Most of it is waiting for CloudFront.

## 1. Prepare the account

1. [Create an AWS account](https://aws.amazon.com/free/) if you do not have one. New customers choose between two plans:
   - **Free plan**: no charges, for six months or until the credits run out. AWS then closes the account unless you upgrade.
   - **Paid plan**: the same credits, then you pay for what you use.
2. Turn on MFA for the root user, then stop using it. Create an everyday admin user in IAM Identity Center.
3. Install [Node.js](https://nodejs.org) 22 or newer and the [AWS CLI](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html).
4. Connect the CLI with `aws configure sso`. Pick `us-east-1` as the Region.
5. Check it worked. This should print your account number:

   ```bash
   aws sts get-caller-identity
   ```

   If you named the profile something other than `default`, first run `export AWS_PROFILE=your-profile-name`.

## 2. Prepare the project

```bash
npm ci
npm run bootstrap
```

Bootstrapping is needed once per account and Region. It creates a small bucket and some roles that the CDK uses to deploy.

## 3. Turn on the spending alert

Do this before anything else, so you hear about a surprise early.

```bash
ALERT_EMAIL=you@example.com npm run deploy:alert
```

In Windows PowerShell, run `$env:ALERT_EMAIL = "you@example.com"` first, then `npm run deploy:alert`.

You get an email when the month's usage passes $1, or is on course to pass $5, before credits are taken off. A budget warns you. It does not switch anything off.

## 4. Deploy the website

```bash
npm run deploy
```

The CDK lists the permissions it is about to create and asks you to confirm. At the end it prints `WebsiteUrl`. Open it.

## 5. Add yourself as an admin

```bash
npm run add-admin -- you@example.com
```

Cognito emails you a temporary password. Log in at `/admin/` on your new address and choose your own.

## 6. Look around

Open the AWS console and find each piece: the stack in CloudFormation, the items in DynamoDB, the files in S3, the logs in CloudWatch. Save some screenshots for your portfolio, because they outlast the site.

## 7. Delete it

```bash
npm run destroy
```

This deletes the website, its content, its photos and its logins for good. `npm run deploy` brings back a fresh copy at a new address.

What stays, and why:

- **The spending alert.** Remove it with `npm run cdk -w infra -- destroy MarigoldBudget`.
- **The bootstrap stack** (`CDKToolkit`), with copies of what you deployed in its bucket. It costs a cent or less a month. To remove it, empty its bucket, then delete the stack in CloudFormation.
- **Possibly a tiny log group** from a CDK helper function, in CloudWatch under `/aws/lambda/MarigoldSite-`.

## If something goes wrong

| Problem | Try this |
|---|---|
| `Unable to resolve AWS account` | The CLI is not logged in. Run `aws sso login`. |
| `This stack uses assets, so the toolkit stack must be deployed` | Run `npm run bootstrap` for this Region. |
| `deploy:alert` fails with `Set ALERT_EMAIL` | Set the address as shown in step 3. |
| No email with the temporary password | Check spam. Otherwise delete the user in the Cognito console and run `add-admin` again. |
| The dashboard says it could not load | Look in the `AdminApiLogs` log group in CloudWatch. |
| A change is not on the website yet | CloudFront keeps the content for 30 seconds. Refresh after that. |
