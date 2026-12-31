import { fileURLToPath } from "node:url"
import { marshall } from "@aws-sdk/util-dynamodb"
import { Annotations, CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from "aws-cdk-lib"
import { HttpApi, HttpMethod, HttpStage } from "aws-cdk-lib/aws-apigatewayv2"
import { HttpUserPoolAuthorizer } from "aws-cdk-lib/aws-apigatewayv2-authorizers"
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations"
import * as cloudfront from "aws-cdk-lib/aws-cloudfront"
import { HttpOrigin, S3BucketOrigin } from "aws-cdk-lib/aws-cloudfront-origins"
import * as cognito from "aws-cdk-lib/aws-cognito"
import { AttributeType, Billing, TableV2 } from "aws-cdk-lib/aws-dynamodb"
import { PolicyStatement } from "aws-cdk-lib/aws-iam"
import { Architecture, Runtime } from "aws-cdk-lib/aws-lambda"
import { NodejsFunction } from "aws-cdk-lib/aws-lambda-nodejs"
import { LogGroup, RetentionDays } from "aws-cdk-lib/aws-logs"
import * as s3 from "aws-cdk-lib/aws-s3"
import { BucketDeployment, CacheControl, Source } from "aws-cdk-lib/aws-s3-deployment"
import { AwsCustomResource, AwsCustomResourcePolicy, PhysicalResourceId } from "aws-cdk-lib/custom-resources"
import { defaultStylists } from "@refinery/shared"
import type { Construct } from "constructs"

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url))

export type SiteStackProps = StackProps & {
  /** The built website. Tests pass a stand-in so they do not need a build. */
  websiteDir?: string
}

/** The whole website: one stack to create, one to delete. */
export class SiteStack extends Stack {
  constructor(scope: Construct, id: string, { websiteDir = path("../../web/out"), ...props }: SiteStackProps = {}) {
    super(scope, id, { ...props, description: "Refinery Studio: serverless salon website" })

    // ============================================================ Data

    const table = new TableV2(this, "Content", {
      partitionKey: { name: "pk", type: AttributeType.STRING },
      sortKey: { name: "sk", type: AttributeType.STRING },
      billing: Billing.onDemand(), // Pay per request, so an idle site costs nothing
      removalPolicy: RemovalPolicy.DESTROY, // A demo: deleting the stack deletes the data
    })

    // Neither bucket is public. Visitors can only reach them through CloudFront.
    const privateBucket: s3.BucketProps = {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    }
    const websiteBucket = new s3.Bucket(this, "Website", privateBucket)
    const photoBucket = new s3.Bucket(this, "Photos", {
      ...privateBucket,
      // Any site may try to upload, but only with a form signed by the admin API. The site's own
      // address cannot go here: CloudFront needs the bucket first, so it does not exist yet.
      cors: [{ allowedOrigins: ["*"], allowedMethods: [s3.HttpMethods.POST], allowedHeaders: ["*"] }],
      lifecycleRules: [{ prefix: "pending/", expiration: Duration.days(1) }],
    })

    // ============================================================ Login

    const users = new cognito.UserPool(this, "Admins", {
      signInAliases: { email: true },
      signInCaseSensitive: false,
      selfSignUpEnabled: false, // Only someone with AWS access can add an admin
      passwordPolicy: { minLength: 12, requireSymbols: false, tempPasswordValidity: Duration.days(3) },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      featurePlan: cognito.FeaturePlan.LITE,
      removalPolicy: RemovalPolicy.DESTROY,
    })
    new cognito.CfnUserPoolGroup(this, "AdminGroup", {
      userPoolId: users.userPoolId,
      groupName: "admins", // Checked in api/src/admin-handler.ts
      description: "Can change the website",
    })
    const loginClient = users.addClient("Dashboard", {
      authFlows: { userPassword: true },
      disableOAuth: true,
      preventUserExistenceErrors: true, // The same answer for a wrong email and a wrong password
      accessTokenValidity: Duration.hours(1),
    })

    // ============================================================ API

    const lambda = (name: string, entry: string, environment: Record<string, string>) =>
      new NodejsFunction(this, name, {
        entry: path(`../../api/src/${entry}`),
        runtime: Runtime.NODEJS_24_X,
        architecture: Architecture.ARM_64, // Cheaper per second than x86
        memorySize: 256,
        timeout: Duration.seconds(10),
        environment,
        // The AWS SDK is bundled too, so the version tested is the version that runs
        bundling: { minify: true, externalModules: [] },
        depsLockFilePath: path("../../package-lock.json"),
        logGroup: new LogGroup(this, `${name}Logs`, {
          retention: RetentionDays.ONE_WEEK,
          removalPolicy: RemovalPolicy.DESTROY,
        }),
      })

    const publicFunction = lambda("PublicApi", "public.ts", { TABLE_NAME: table.tableName })
    const adminFunction = lambda("AdminApi", "admin.ts", {
      TABLE_NAME: table.tableName,
      PHOTO_BUCKET: photoBucket.bucketName,
    })

    // Least privilege: the function anyone can call is only able to read the table
    table.grant(publicFunction, "dynamodb:Query")
    table.grant(adminFunction, "dynamodb:Query", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:DeleteItem")
    adminFunction.addToRolePolicy(
      new PolicyStatement({
        actions: ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
        resources: [photoBucket.arnForObjects("pending/*"), photoBucket.arnForObjects("photos/*")],
      }),
    )
    // Without this, S3 reports a missing file as "access denied"
    adminFunction.addToRolePolicy(
      new PolicyStatement({ actions: ["s3:ListBucket"], resources: [photoBucket.bucketArn] }),
    )

    const api = new HttpApi(this, "Api", { createDefaultStage: false })
    new HttpStage(this, "ApiStage", {
      httpApi: api,
      stageName: "$default",
      autoDeploy: true,
      throttle: { rateLimit: 20, burstLimit: 40 }, // Caps what a flood of requests can cost
    })
    api.addRoutes({
      path: "/api/content",
      methods: [HttpMethod.GET],
      integration: new HttpLambdaIntegration("PublicIntegration", publicFunction),
    })
    api.addRoutes({
      path: "/api/admin/{proxy+}",
      methods: [HttpMethod.GET, HttpMethod.POST, HttpMethod.PUT, HttpMethod.DELETE],
      integration: new HttpLambdaIntegration("AdminIntegration", adminFunction),
      // API Gateway checks the login token itself, so a bad one never starts the function
      authorizer: new HttpUserPoolAuthorizer("AdminAuthorizer", users, { userPoolClients: [loginClient] }),
    })

    // ============================================================ CDN

    const cognitoUrl = `https://cognito-idp.${this.region}.${this.urlSuffix}`
    const headers = new cloudfront.ResponseHeadersPolicy(this, "SecurityHeaders", {
      securityHeadersBehavior: {
        contentSecurityPolicy: {
          override: true,
          contentSecurityPolicy: [
            "default-src 'self'",
            "script-src 'self' 'unsafe-inline'", // Next.js puts small start-up scripts in the page
            "style-src 'self' 'unsafe-inline'",
            "img-src 'self' blob: data: https://d2zdpiztbgorvt.cloudfront.net", // Booksy, for a few default photos
            `connect-src 'self' ${cognitoUrl} https://${photoBucket.bucketRegionalDomainName}`,
            "object-src 'none'",
            "base-uri 'self'",
            "form-action 'self'",
            "frame-ancestors 'none'",
          ].join("; "),
        },
        contentTypeOptions: { override: true },
        frameOptions: { frameOption: cloudfront.HeadersFrameOption.DENY, override: true },
        referrerPolicy: {
          referrerPolicy: cloudfront.HeadersReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN,
          override: true,
        },
        strictTransportSecurity: { accessControlMaxAge: Duration.days(365), override: true },
      },
    })

    // S3 has no idea of "the index page of a folder", so /admin/ becomes /admin/index.html here
    const folderIndex = new cloudfront.Function(this, "FolderIndex", {
      runtime: cloudfront.FunctionRuntime.JS_2_0,
      code: cloudfront.FunctionCode.fromFile({ filePath: path("./folder-index.js") }),
    })

    const { ViewerProtocolPolicy, CachePolicy, AllowedMethods, OriginRequestPolicy } = cloudfront
    const secure = { viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS, responseHeadersPolicy: headers }
    const websiteOrigin = S3BucketOrigin.withOriginAccessControl(websiteBucket, {
      // LIST makes S3 answer 404 for a missing page instead of 403
      originAccessLevels: [cloudfront.AccessLevel.READ, cloudfront.AccessLevel.LIST],
    })
    // The warning is about "/" listing the bucket's files. defaultRootObject below prevents that.
    Annotations.of(this).acknowledgeWarning("@aws-cdk/aws-cloudfront-origins:listBucketSecurityRisk")
    const apiOrigin = new HttpOrigin(`${api.apiId}.execute-api.${this.region}.${this.urlSuffix}`)

    const distribution = new cloudfront.Distribution(this, "Cdn", {
      comment: "Refinery Studio",
      defaultRootObject: "index.html",
      priceClass: cloudfront.PriceClass.PRICE_CLASS_100,
      httpVersion: cloudfront.HttpVersion.HTTP2_AND_3,
      // Applies to every path, which is why the API never answers 404 itself
      errorResponses: [{ httpStatus: 404, responsePagePath: "/404.html", ttl: Duration.minutes(1) }],
      defaultBehavior: {
        ...secure,
        origin: websiteOrigin,
        cachePolicy: CachePolicy.CACHING_OPTIMIZED,
        functionAssociations: [{ function: folderIndex, eventType: cloudfront.FunctionEventType.VIEWER_REQUEST }],
      },
      additionalBehaviors: {
        "/photos/*": {
          ...secure,
          origin: S3BucketOrigin.withOriginAccessControl(photoBucket),
          cachePolicy: CachePolicy.CACHING_OPTIMIZED,
        },
        "/api/admin/*": {
          ...secure,
          origin: apiOrigin,
          allowedMethods: AllowedMethods.ALLOW_ALL,
          cachePolicy: CachePolicy.CACHING_DISABLED,
          originRequestPolicy: OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
        },
        "/api/*": {
          ...secure,
          origin: apiOrigin,
          // The API says how long its answer may be kept. Nothing about the visitor is part of the key.
          cachePolicy: new CachePolicy(this, "ApiCache", {
            minTtl: Duration.seconds(0),
            defaultTtl: Duration.seconds(0),
            maxTtl: Duration.minutes(1),
            enableAcceptEncodingGzip: true,
            enableAcceptEncodingBrotli: true,
          }),
        },
      },
    })

    // ============================================================ Content

    // File names in _next/static change whenever their contents do, so browsers can keep them forever
    const uploadLogs = new LogGroup(this, "UploadLogs", {
      retention: RetentionDays.ONE_WEEK,
      removalPolicy: RemovalPolicy.DESTROY,
    })
    const assets = new BucketDeployment(this, "UploadAssets", {
      destinationBucket: websiteBucket,
      sources: [Source.asset(websiteDir, { exclude: ["*", "!_next", "!_next/static", "!_next/static/**"] })],
      cacheControl: [CacheControl.fromString("public, max-age=31536000, immutable")],
      prune: false, // Pages that are already open may still need the last version's files
      memoryLimit: 256,
      logGroup: uploadLogs,
    })
    const pages = new BucketDeployment(this, "UploadPages", {
      destinationBucket: websiteBucket,
      sources: [
        Source.asset(websiteDir, { exclude: ["_next/static"] }),
        // Read by web/lib/auth.ts. These are addresses, not secrets.
        Source.jsonData("config.json", { userPoolClientId: loginClient.userPoolClientId, authUrl: `${cognitoUrl}/` }),
      ],
      exclude: ["_next/static/*"],
      cacheControl: [CacheControl.fromString("public, max-age=0, s-maxage=86400")],
      distribution, // Clears CloudFront's copies after each deploy
      distributionPaths: ["/*"],
      memoryLimit: 256,
      logGroup: uploadLogs,
    })
    pages.node.addDependency(assets) // So no page goes live before the files it needs

    // Runs once, when the stack is created. Later deploys leave the owner's stylists alone.
    new AwsCustomResource(this, "FirstStylists", {
      onCreate: {
        service: "DynamoDB",
        action: "batchWriteItem",
        parameters: {
          RequestItems: {
            [table.tableName]: defaultStylists.map((stylist, index) => ({
              PutRequest: {
                Item: marshall({ pk: "SITE", sk: `STYLIST#${stylist.id}`, sort_order: index + 1, ...stylist }),
              },
            })),
          },
        },
        physicalResourceId: PhysicalResourceId.of("first-stylists"),
      },
      policy: AwsCustomResourcePolicy.fromStatements([
        new PolicyStatement({ actions: ["dynamodb:BatchWriteItem"], resources: [table.tableArn] }),
      ]),
      installLatestAwsSdk: false,
      logGroup: new LogGroup(this, "FirstStylistsLogs", {
        retention: RetentionDays.ONE_WEEK,
        removalPolicy: RemovalPolicy.DESTROY,
      }),
    })

    new CfnOutput(this, "WebsiteUrl", { value: `https://${distribution.distributionDomainName}` })
    new CfnOutput(this, "UserPoolId", { value: users.userPoolId, description: "Used by npm run add-admin" })
  }
}
