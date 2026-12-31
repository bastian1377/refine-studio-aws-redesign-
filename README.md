# Refinery Studio on AWS

A salon website with an owner's dashboard, built entirely from AWS serverless services and defined in code with the AWS CDK. One command creates it and one command deletes it.

Visitors browse services, a gallery and stylists. The owner logs in at `/admin/` to change photos, services and stylists without touching code. It is a rebuild of a site I first made for a real salon with Vercel and Supabase. The owner agreed to the content being used here, under a different name. This is a portfolio project, not the salon's own website.

![The website's home page](docs/images/home.png)

![The owner's dashboard](docs/images/dashboard.png)

## Architecture

```mermaid
flowchart LR
  Browser([Browser])

  subgraph AWS
    CF[CloudFront<br>HTTPS and caching]
    Web[(S3<br>website files)]
    Photos[(S3<br>photos)]
    API[API Gateway<br>HTTP API]
    Pub[Lambda<br>public API]
    Adm[Lambda<br>admin API]
    DB[(DynamoDB<br>content)]
    Cog[Cognito<br>admin login]
  end

  Browser --> CF
  CF -->|pages| Web
  CF -->|/photos/*| Photos
  CF -->|/api/*| API
  API -->|anyone| Pub
  API -->|valid login only| Adm
  Pub -->|read only| DB
  Adm --> DB
  Adm --> Photos
  Browser -.->|email and password| Cog
  Browser -.->|signed upload| Photos
  Cog -.->|token checked by| API
```

| Need | Service | Why this one |
|---|---|---|
| Serve the site | S3 + CloudFront | Pages are plain files, so there is no web server to pay for or patch |
| Run code | API Gateway + Lambda | Billed per request, nothing when idle |
| Store content | DynamoDB, on-demand | No hourly charge, unlike RDS |
| Store photos | S3 | Uploads go straight from the browser with a signed form |
| Admin login | Cognito | Passwords never reach this project's code |
| Watch spending | AWS Budgets | Emails when the bill passes $1 |
| Create and delete it all | AWS CDK (TypeScript) | The whole setup is reviewed and versioned like any other code |

[How it works](docs/how-it-works.md) follows a request through every service and explains the trade-offs.

## Security

- Both buckets are private. Only CloudFront can read them, through Origin Access Control.
- API Gateway checks the login token before the admin function starts, then the function checks the `admins` group.
- The public function can only run `Query` on one table. It has no write access.
- Uploads are limited by type and size, checked by their actual bytes, and invisible until they pass.
- Nobody can sign themselves up, and API requests are throttled.

## Run it on your computer

You need [Node.js](https://nodejs.org) 22 or newer. You do not need an AWS account.

```bash
git clone https://github.com/bastian1377/refine-studio-aws-redesign-.git
cd refine-studio-aws-redesign-
npm ci
npm run dev
```

Open <http://localhost:3000>, or <http://localhost:3000/admin/> with `owner@example.com` and `demo-password`. This runs the real API code against local stand-ins for the AWS services, and forgets everything when you stop it.

## Deploy it to AWS

[Deploying](docs/deploying.md) goes step by step, starting with the spending alert. In short:

```bash
aws login                                          # sign in through the browser, no access keys
npm run bootstrap                                  # once per AWS account and Region
ALERT_EMAIL=you@example.com npm run deploy:alert   # the spending alert, first
npm run deploy                                     # the website; prints its address
npm run add-admin -- you@example.com               # a dashboard login
npm run destroy                                    # delete the website and its data
```

## Cost

At demo traffic this should cost between nothing and a few cents a month. Nothing in it bills by the hour. Prices are for US East, checked in December 2026.

| Service | Ongoing free allowance per month | Beyond that |
|---|---|---|
| [CloudFront](https://aws.amazon.com/free/networking/) | 1 TB and 10 million requests | Per GB and per request |
| [Lambda](https://aws.amazon.com/lambda/pricing/) | 1 million requests and 400,000 GB-seconds | Per request and per millisecond |
| [Cognito](https://aws.amazon.com/cognito/pricing/) | 10,000 active users | Per user |
| [DynamoDB](https://aws.amazon.com/dynamodb/pricing/) | 25 GB of storage | On-demand: $0.125 per million reads, $0.625 per million writes |
| [API Gateway](https://aws.amazon.com/api-gateway/pricing/) | None | $1.00 per million requests |
| S3 | None | Cents per GB. The site is under 5 MB |

## Project structure

| Path | Contents |
|---|---|
| `web/` | The Next.js website and dashboard, exported as static files |
| `api/` | The two Lambda functions |
| `shared/` | Content types, validation and defaults used by both |
| `infra/` | The CDK code: `site-stack.ts` is the website, `budget-stack.ts` is the alert |
| `scripts/` | The local version of AWS and the add-admin command |
| `docs/` | How it works, and how to deploy it |

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Runs everything locally |
| `npm test` | Tests the API and the CDK stacks |
| `npm run typecheck` | Checks types in every package |
| `npm run synth` | Builds the site and generates the CloudFormation templates without deploying |

GitHub Actions runs the last three on every pull request.
