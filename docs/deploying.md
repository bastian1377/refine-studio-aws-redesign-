# Deploying to AWS

Allow about half an hour the first time. Most of it is waiting for CloudFront.

## 1. Prepare the account

AWS has two kinds of account. How you sign in tells you which one you have.

| | You sign in with Google, GitHub, Apple or Amazon | You sign in with an email and an AWS password |
|---|---|---|
| Kind | [New AWS experience](https://docs.aws.amazon.com/accounts/latest/reference/sign-up-for-aws.html) | Standard account |
| Where things live | In a **project**, which has its own AWS account | In the account itself |
| Region | One, chosen by AWS from your address | Any. This guide uses `us-east-1` |
| Before you start | Nothing. You already have admin access to your project | Turn on MFA for the root user, then create an admin user and use that |

An email that ends in `@gmail.com` does not make it the first kind. What matters is whether you press a "Google" button to sign in.

Every service in this project is [included in the Free plan](https://docs.aws.amazon.com/accounts/latest/reference/supported-services-sign-up-new.html) of the new experience. On a Free plan AWS charges nothing. It ends after six months or when the credits run out, whichever comes first. On a Paid plan of the new experience, you can also [set a spend limit](https://docs.aws.amazon.com/accounts/latest/reference/create-spend-limit.html), which pauses the project when it is reached.

## 2. Connect your computer

1. Install [Node.js](https://nodejs.org) 22 or newer, [Git](https://git-scm.com/downloads) and the [AWS CLI](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html), version 2.32.0 or newer. Check with `aws --version`.
2. Sign in. This opens your browser, where you sign in the usual way and pick your project or account:

   ```bash
   aws login
   ```

   There are no access keys to create, copy or leak. The sign-in is temporary.
3. Check it worked. The first command prints your account number, and the second shows the Region:

   ```bash
   aws sts get-caller-identity
   aws configure list
   ```

   In the new AWS experience, the Region must be your project's own. The AWS console shows it at the top of the page. To correct it, run `aws configure set region your-region`.

## 3. Prepare the project

```bash
git clone https://github.com/bastian1377/refine-studio-aws-redesign-.git
cd refine-studio-aws-redesign-
npm ci
npm run bootstrap
```

Bootstrapping is needed once per account and Region. It creates a small bucket and some roles that the CDK uses to deploy.

## 4. Turn on the spending alert

Do this before anything else, so you hear about a surprise early.

```bash
ALERT_EMAIL=you@example.com npm run deploy:alert
```

In Windows PowerShell, run `$env:ALERT_EMAIL = "you@example.com"` first, then `npm run deploy:alert`.

You get an email when the month's usage passes $1, or is on course to pass $5, before credits are taken off. A budget warns you. It does not switch anything off.

## 5. Deploy the website

```bash
npm run deploy
```

The CDK lists the permissions it is about to create and asks you to confirm. At the end it prints `WebsiteUrl`. Open it.

## 6. Add yourself as an admin

```bash
npm run add-admin -- you@example.com
```

Cognito emails you a temporary password. Log in at `/admin/` on your new address and choose your own.

## 7. Look around

Open the AWS console and find each piece: the stack in CloudFormation, the items in DynamoDB, the files in S3, the logs in CloudWatch. Save some screenshots for your portfolio, because they outlast the site.

## 8. Delete it

```bash
npm run destroy
```

This deletes the website, its content, its photos and its logins for good. `npm run deploy` brings back a fresh copy at a new address.

What stays, and why:

- **The spending alert.** Remove it with `npm run cdk -w infra -- destroy RefineryBudget`.
- **The bootstrap stack** (`CDKToolkit`), with copies of what you deployed in its bucket. It costs a cent or less a month. To remove it, empty its bucket, then delete the stack in CloudFormation.
- **Possibly a tiny log group** from a CDK helper function, in CloudWatch under `/aws/lambda/RefinerySite-`.

## If something goes wrong

| Problem | Try this |
|---|---|
| `Unable to resolve AWS account` | The CLI is not logged in. Run `aws login` again. Sign-ins expire. |
| `explicit deny in a service control policy` | You may be in the wrong Region for your project. Check step 2. |
| `This stack uses assets, so the toolkit stack must be deployed` | Run `npm run bootstrap` for this Region. |
| `deploy:alert` fails with `Set ALERT_EMAIL` | Set the address as shown in step 4. |
| No email with the temporary password | Check spam. Otherwise delete the user in the Cognito console and run `add-admin` again. |
| The dashboard says it could not load | Look in the `AdminApiLogs` log group in CloudWatch. |
| A change is not on the website yet | CloudFront keeps the content for 30 seconds. Refresh after that. |
