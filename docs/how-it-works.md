# How it works

This guide is for someone who knows what the AWS services are, but has not wired them together in code. Each part names the file to open alongside it.

## The idea

The original site ran on a server that built pages on request. A server has to be running, or at least ready, and that is what costs money.

This version splits the job in two:

1. **Things that are the same for everyone** (pages, styles, scripts) are built once and stored as files.
2. **Things that change** (content, logins, uploads) go through a small API that only runs when called.

That split is what makes the idle cost almost zero. It is the "static front end, serverless back end" pattern from the Solutions Architect exam.

## What happens when someone visits

1. The browser asks **CloudFront** for the page. CloudFront is the only public door.
2. If CloudFront has a copy nearby, it answers at once. If not, it fetches the file from the private **S3** bucket.
3. The page appears with its built-in content, then asks for `/api/content`.
4. CloudFront passes that to **API Gateway**, which starts the public **Lambda** function.
5. The function runs one `Query` on **DynamoDB** and returns the stylists, photos and prices the owner has changed.
6. The page updates. CloudFront keeps that answer for 30 seconds, so a thousand visitors in that time cost about one database read per CloudFront location.

If the API is down, step 3 still works, so visitors see a complete page.

*Files: `web/app/page.tsx`, `api/src/public-handler.ts`*

## What happens when the owner logs in

1. The browser sends the email and password straight to **Cognito** over HTTPS.
2. Cognito returns a **token**: a signed note that says who this is, which groups they are in, and when it expires.
3. Every dashboard request carries the token.
4. **API Gateway** checks the signature and expiry. A bad token is refused before any code runs.
5. The admin **Lambda** checks that the token lists the `admins` group.

Steps 4 and 5 are authentication (who are you?) and authorization (are you allowed?).

Anyone can download the dashboard's empty page, because it is just a file. That is fine: it holds no data, and the API will not give it any without a token.

*Files: `web/lib/auth.ts`, `api/src/admin-handler.ts`*

## What happens when the owner uploads a photo

1. The dashboard asks the admin API for permission to upload.
2. The API returns a **presigned form**. It lets the browser put one file, of a set type and at most 4 MB, in one place, for five minutes.
3. The browser sends the photo directly to S3, into `pending/`. CloudFront does not serve that folder.
4. The dashboard tells the API it is done. The API reads the first bytes to confirm it is really an image, then copies it to `photos/`.
5. The old photo is deleted if nothing else uses it.
6. Uploads that are never finished are deleted by a **lifecycle rule** after a day.

The photo never passes through Lambda, so there is no size limit to hit and no compute time to pay for.

*File: `api/src/photos.ts`*

## How the data is stored

There is one DynamoDB table with one partition key value, `SITE`. The sort key says what each item is:

| pk | sk | What it holds |
|---|---|---|
| `SITE` | `STYLIST#stylist1` | Name, role, bio, booking link |
| `SITE` | `SERVICE#barber-toddler-cuts-yanet` | An edited title, description, price and time |
| `SITE` | `SLOT#hero` | Which photo a spot shows |
| `SITE` | `IMAGE#4e60…` | Where an uploaded photo is in S3 |

In a relational database these would be four tables and four queries. DynamoDB works the other way round: start from the question the app asks ("give me everything for the page") and store the data so one query answers it.

Putting everything in one partition would be wrong for a large app, because a partition has a throughput limit. For one salon with under a hundred items, it is the simplest choice.

*File: `api/src/store.ts`*

## How the CDK turns this into AWS

`infra/lib/site-stack.ts` describes everything in TypeScript. When you deploy:

1. The CDK runs that file and produces a **CloudFormation** template. You can see one without deploying: run `npm run synth`, then look in `infra/cdk.out`.
2. It uploads the website files and Lambda code to the bootstrap bucket.
3. CloudFormation compares the template with what exists and makes only the needed changes.

Three small examples of what the code saves you from doing by hand:

- `table.grant(publicFunction, "dynamodb:Query")` writes the IAM policy, for exactly one action on one table.
- `S3BucketOrigin.withOriginAccessControl(bucket)` creates the access control and the bucket policy that trusts only this distribution.
- `authorizer: new HttpUserPoolAuthorizer(...)` connects Cognito to API Gateway.

To learn from it, change one thing, such as `memorySize`, and run `npm run cdk -w infra -- diff` against a deployed stack. It shows what would change before anything does.

## How it was built

The order matters more than the code. Each step could be checked before the next one began.

1. **List what the old site relied on.** Hosting, database, photo storage, login. Each became one AWS choice.
2. **Set the limits.** Near-zero cost, easy to delete. That ruled out anything billed by the hour: EC2, RDS, NAT Gateway, a load balancer.
3. **Make the website static.** The old pages ran code on a server. That code moved to the API.
4. **Write the API with plain inputs.** The handlers receive their database and photo storage, so tests and `npm run dev` can hand them local ones.
5. **Describe the infrastructure**, starting with storage, then login, API and CDN, because each needs the one before.
6. **Test the rules that matter.** `infra/test/stacks.test.ts` fails if a bucket becomes public or an admin route loses its login check.

## Choices and trade-offs

| Choice | Instead of | What it costs |
|---|---|---|
| S3 + CloudFront | Amplify Hosting | More to set up. Amplify can run this kind of site, but it hides the parts this project is meant to show. |
| DynamoDB | RDS | No joins or ad-hoc SQL. RDS bills by the hour even when idle. |
| Lambda | Fargate or EC2 | The first request after a quiet spell is slower (a "cold start"). |
| HTTP API | REST API | Fewer features, such as usage plans, for a lower price. |
| On-demand capacity | Provisioned | Provisioned has a free allowance, but needs sizing. On-demand is pennies at this scale and never throttles a demo. |
| Password sent to Cognito over HTTPS | SRP or the hosted login page | SRP avoids sending the password at all, but needs a library. The hosted page adds a redirect. |
| One-hour login, no refresh token | Staying logged in | The owner logs in again after an hour. Removing an admin takes up to an hour to apply. |
| CloudFront caching for 30 seconds | No caching | Visitors see changes up to 30 seconds late. |

## What a real business would add

- A custom domain, with Route 53 and an ACM certificate
- AWS WAF in front of CloudFront (it has a monthly fee)
- MFA for admins in Cognito
- DynamoDB point-in-time recovery, and `RETAIN` instead of `DESTROY` on the data
- CloudWatch alarms on Lambda errors
- Deploys from GitHub Actions using OIDC, so no AWS keys are stored
- Separate accounts for testing and production

## Questions you may be asked

**Why is there no VPC?** Nothing here needs one. Lambda reaches DynamoDB and S3 through their AWS endpoints, and IAM controls access. A VPC would add complexity, and a NAT Gateway bills by the hour.

**How does it scale?** Every service scales by itself. The first limits you would hit are the API throttle (20 requests a second, set on purpose) and the single DynamoDB partition.

**What if a Region goes down?** CloudFront keeps serving pages it has cached, for up to a day. Content changes stop. DynamoDB global tables and a second Region would fix that, at a price that makes no sense for one salon.

**How do you stop a surprise bill?** Nothing runs when idle, requests are throttled, CloudFront absorbs repeat traffic, uploads need a login, and a budget emails at $1.

**Can someone skip CloudFront and call API Gateway directly?** Yes, its address is reachable. The throttle and login checks sit in API Gateway for that reason. S3 cannot be reached directly at all, except with a signed upload form.
