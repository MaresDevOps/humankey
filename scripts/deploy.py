"""Despliega HumanKey en AWS (idempotente).

Requiere AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_REGION y GEMINI_API_KEY en el entorno.
Crea: DynamoDB, SNS, IAM role, Lambda, API Gateway (HTTP API), S3 + CloudFront.
"""
import io, json, os, subprocess, sys, time, zipfile, mimetypes
from pathlib import Path
import boto3
from botocore.exceptions import ClientError

ROOT = Path(__file__).resolve().parent.parent
NAME = "humankey"
REGION = os.environ.get("AWS_REGION") or "us-east-2"
session = boto3.Session(region_name=REGION)
account = session.client("sts").get_caller_identity()["Account"]
ddb, sns, iam, lam = (session.client(s) for s in ("dynamodb", "sns", "iam", "lambda"))
apigw, s3, cf = session.client("apigatewayv2"), session.client("s3"), session.client("cloudfront")


def log(msg):
    print(f"==> {msg}", flush=True)


def node(*args, cwd):
    subprocess.run(["node", *args], cwd=cwd, check=True, env={**os.environ})


def table():
    try:
        ddb.create_table(
            TableName=NAME, BillingMode="PAY_PER_REQUEST",
            AttributeDefinitions=[{"AttributeName": "pk", "AttributeType": "S"}, {"AttributeName": "sk", "AttributeType": "S"}],
            KeySchema=[{"AttributeName": "pk", "KeyType": "HASH"}, {"AttributeName": "sk", "KeyType": "RANGE"}],
        )
        log("DynamoDB: tabla creada")
    except ddb.exceptions.ResourceInUseException:
        log("DynamoDB: tabla ya existe")
    ddb.get_waiter("table_exists").wait(TableName=NAME)
    return ddb.describe_table(TableName=NAME)["Table"]["TableArn"]


def topic():
    arn = sns.create_topic(Name=f"{NAME}-alertas")["TopicArn"]
    email = os.environ.get("ALERT_EMAIL")
    if email:
        subs = sns.list_subscriptions_by_topic(TopicArn=arn)["Subscriptions"]
        if not any(s["Endpoint"] == email for s in subs):
            sns.subscribe(TopicArn=arn, Protocol="email", Endpoint=email)
            log(f"SNS: confirma la suscripción en {email}")
    log("SNS: tópico listo")
    return arn


def role(table_arn, topic_arn):
    rname = f"{NAME}-lambda"
    trust = {"Version": "2012-10-17", "Statement": [{"Effect": "Allow", "Principal": {"Service": "lambda.amazonaws.com"}, "Action": "sts:AssumeRole"}]}
    created = False
    try:
        arn = iam.create_role(RoleName=rname, AssumeRolePolicyDocument=json.dumps(trust))["Role"]["Arn"]
        created = True
    except iam.exceptions.EntityAlreadyExistsException:
        arn = iam.get_role(RoleName=rname)["Role"]["Arn"]
    except ClientError as e:
        if e.response["Error"]["Code"] != "AccessDenied":
            raise
        fallback = os.environ.get("LAMBDA_ROLE", "PowerUser-lambda-1")
        log(f"IAM: sin permiso para crear roles, uso el rol existente {fallback}")
        return f"arn:aws:iam::{account}:role/{fallback}"
    iam.attach_role_policy(RoleName=rname, PolicyArn="arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole")
    iam.put_role_policy(RoleName=rname, PolicyName="app", PolicyDocument=json.dumps({"Version": "2012-10-17", "Statement": [
        {"Effect": "Allow", "Action": ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:Query", "dynamodb:ConditionCheckItem"], "Resource": table_arn},
        {"Effect": "Allow", "Action": "sns:Publish", "Resource": topic_arn},
    ]}))
    if created:
        log("IAM: esperando propagación del rol")
        time.sleep(12)
    log("IAM: rol listo")
    return arn


def function(role_arn, table_arn, topic_arn):
    fname = f"{NAME}-api"
    node("build.mjs", cwd=ROOT / "backend")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.write(ROOT / "backend/dist/index.mjs", "index.mjs")
    env = {"Variables": {"TABLE_NAME": NAME, "TOPIC_ARN": topic_arn, "GEMINI_API_KEY": os.environ["GEMINI_API_KEY"],
                         "GEMINI_MODEL": os.environ.get("GEMINI_MODEL", "gemini-3.5-flash")}}
    cfg = dict(Runtime="nodejs22.x", Role=role_arn, Handler="index.handler", Timeout=90, MemorySize=512, Environment=env)
    try:
        for attempt in range(5):
            try:
                arn = lam.create_function(FunctionName=fname, Code={"ZipFile": buf.getvalue()}, **cfg)["FunctionArn"]
                break
            except lam.exceptions.InvalidParameterValueException:
                time.sleep(6)
        log("Lambda: función creada")
    except lam.exceptions.ResourceConflictException:
        lam.update_function_code(FunctionName=fname, ZipFile=buf.getvalue())
        lam.get_waiter("function_updated_v2").wait(FunctionName=fname)
        arn = lam.update_function_configuration(FunctionName=fname, **cfg)["FunctionArn"]
        log("Lambda: función actualizada")
    lam.get_waiter("function_updated_v2").wait(FunctionName=fname)
    return arn


def function_url(fn_arn):
    cors = {"AllowOrigins": ["*"], "AllowMethods": ["GET", "POST"], "AllowHeaders": ["content-type"]}
    try:
        url = lam.create_function_url_config(FunctionName=fn_arn, AuthType="NONE", Cors=cors)["FunctionUrl"]
        lam.add_permission(FunctionName=fn_arn, StatementId="url-public", Action="lambda:InvokeFunctionUrl",
                           Principal="*", FunctionUrlAuthType="NONE")
        lam.add_permission(FunctionName=fn_arn, StatementId="url-invoke", Action="lambda:InvokeFunction",
                           Principal="*", InvokedViaFunctionUrl=True)
    except lam.exceptions.ResourceConflictException:
        url = lam.update_function_url_config(FunctionName=fn_arn, AuthType="NONE", Cors=cors)["FunctionUrl"]
    log(f"Lambda Function URL: {url}")
    return url.rstrip("/")


def api(fn_arn):
    try:
        return api_gateway(fn_arn)
    except ClientError as e:
        if e.response["Error"]["Code"] not in ("AccessDeniedException", "AccessDenied"):
            raise
        log("API Gateway: sin permiso, uso Lambda Function URL")
        return function_url(fn_arn)


def api_gateway(fn_arn):
    existing = [a for a in apigw.get_apis()["Items"] if a["Name"] == NAME]
    cors = {"AllowOrigins": ["*"], "AllowMethods": ["GET", "POST", "OPTIONS"], "AllowHeaders": ["content-type"]}
    if existing:
        api_ = existing[0]
        apigw.update_api(ApiId=api_["ApiId"], CorsConfiguration=cors)
    else:
        api_ = apigw.create_api(Name=NAME, ProtocolType="HTTP", Target=fn_arn, CorsConfiguration=cors)
        lam.add_permission(FunctionName=fn_arn, StatementId=f"apigw-{api_['ApiId']}", Action="lambda:InvokeFunction",
                           Principal="apigateway.amazonaws.com", SourceArn=f"arn:aws:execute-api:{REGION}:{account}:{api_['ApiId']}/*")
    log(f"API Gateway: {api_['ApiEndpoint']}")
    return api_["ApiEndpoint"]


def site(api_url):
    bucket = f"{NAME}-{account}-{REGION}"
    try:
        if REGION == "us-east-1":
            s3.create_bucket(Bucket=bucket)
        else:
            s3.create_bucket(Bucket=bucket, CreateBucketConfiguration={"LocationConstraint": REGION})
        log("S3: bucket creado")
    except ClientError as e:
        if e.response["Error"]["Code"] not in ("BucketAlreadyOwnedByYou",):
            raise
    os.environ["VITE_API_URL"] = api_url
    if os.environ.get("WC_PROJECT_ID") and not os.environ.get("VITE_WC_PROJECT_ID"):
        os.environ["VITE_WC_PROJECT_ID"] = os.environ["WC_PROJECT_ID"]
    if not os.environ.get("VITE_WC_PROJECT_ID"):
        print("AVISO: sin VITE_WC_PROJECT_ID, Tangem real no podrá conectarse")
    node("node_modules/vite/bin/vite.js", "build", cwd=ROOT / "frontend")
    dist = ROOT / "frontend/dist"
    for f in dist.rglob("*"):
        if f.is_file():
            key = f.relative_to(dist).as_posix()
            ctype = mimetypes.guess_type(f.name)[0] or "application/octet-stream"
            cache = "no-cache" if key == "index.html" else "public, max-age=31536000, immutable"
            s3.upload_file(str(f), bucket, key, ExtraArgs={"ContentType": ctype, "CacheControl": cache})
    log("S3: frontend subido")

    dists = cf.list_distributions().get("DistributionList", {}).get("Items", [])
    found = [d for d in dists if d["Comment"] == NAME]
    if found:
        d = found[0]
        cf.create_invalidation(DistributionId=d["Id"], InvalidationBatch={"Paths": {"Quantity": 1, "Items": ["/*"]}, "CallerReference": str(time.time())})
    else:
        oac = cf.create_origin_access_control(OriginAccessControlConfig={
            "Name": f"{NAME}-oac-{int(time.time())}", "SigningProtocol": "sigv4", "SigningBehavior": "always", "OriginAccessControlOriginType": "s3"})["OriginAccessControl"]["Id"]
        origin = f"{bucket}.s3.{REGION}.amazonaws.com"
        d = cf.create_distribution(DistributionConfig={
            "CallerReference": str(time.time()), "Comment": NAME, "Enabled": True, "DefaultRootObject": "index.html",
            "Origins": {"Quantity": 1, "Items": [{"Id": "s3", "DomainName": origin, "OriginAccessControlId": oac,
                                                   "S3OriginConfig": {"OriginAccessIdentity": ""}}]},
            "DefaultCacheBehavior": {"TargetOriginId": "s3", "ViewerProtocolPolicy": "redirect-to-https",
                                     "CachePolicyId": "658327ea-f89d-4fab-a63d-7e88639e58f6", "Compress": True},
            "PriceClass": "PriceClass_100",
        })["Distribution"]
        log("CloudFront: distribución creada (tarda ~5 min en propagarse)")
    s3.put_bucket_policy(Bucket=bucket, Policy=json.dumps({"Version": "2012-10-17", "Statement": [{
        "Effect": "Allow", "Principal": {"Service": "cloudfront.amazonaws.com"}, "Action": "s3:GetObject",
        "Resource": f"arn:aws:s3:::{bucket}/*", "Condition": {"StringEquals": {"AWS:SourceArn": f"arn:aws:cloudfront::{account}:distribution/{d['Id']}"}}}]}))
    return f"https://{d['DomainName']}"


if __name__ == "__main__":
    t_arn = table()
    tp_arn = topic()
    r_arn = role(t_arn, tp_arn)
    f_arn = function(r_arn, t_arn, tp_arn)
    api_url = api(f_arn)
    site_url = site(api_url) if "--no-site" not in sys.argv else None
    out = {"region": REGION, "apiUrl": api_url, "siteUrl": site_url}
    (ROOT / "deploy-output.json").write_text(json.dumps(out, indent=2))
    print(json.dumps(out, indent=2))
