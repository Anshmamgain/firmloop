#!/usr/bin/env bash
# Build the compiler image, push it to ECR, and create or update the Lambda and its function URL.
# Creates (once): ECR repo, an IAM role that can only write CloudWatch logs, the Lambda (arm64),
# and a public function URL guarded by a random token. Writes COMPILER_URL and COMPILER_TOKEN to .env.
#
#   AWS_PROFILE=me AWS_REGION=us-east-1 ./deploy/aws-lambda.sh
set -euo pipefail
REGION=${AWS_REGION:-us-east-1}
NAME=${FUNCTION_NAME:-firmloop-compiler}
ROLE_NAME=${ROLE_NAME:-$NAME-role}
ROOT=$(cd "$(dirname "$0")/.." && pwd)
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
REPO=$ACCOUNT.dkr.ecr.$REGION.amazonaws.com/$NAME

# 1. Image (about 3 GB; the ESP32 core is pre-compiled into it).
docker build --platform linux/arm64 --provenance=false -t "$NAME:latest" "$ROOT/compiler"
aws ecr describe-repositories --repository-names "$NAME" --region "$REGION" >/dev/null 2>&1 \
  || aws ecr create-repository --repository-name "$NAME" --region "$REGION" >/dev/null
aws ecr get-login-password --region "$REGION" | docker login --username AWS --password-stdin "${REPO%%/*}"
docker tag "$NAME:latest" "$REPO:latest"
docker push "$REPO:latest"

# 2. Least-privilege role: logs only. The compiler needs no AWS access at all.
if ! ROLE_ARN=$(aws iam get-role --role-name "$ROLE_NAME" --query Role.Arn --output text 2>/dev/null); then
  ROLE_ARN=$(aws iam create-role --role-name "$ROLE_NAME" --query Role.Arn --output text \
    --assume-role-policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}')
  aws iam attach-role-policy --role-name "$ROLE_NAME" \
    --policy-arn arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole
  sleep 10  # IAM is eventually consistent
fi

# 3. Function + URL.
TOKEN=$(grep -s '^COMPILER_TOKEN=' "$ROOT/.env" | cut -d= -f2- || true)
TOKEN=${TOKEN:-$(openssl rand -hex 24)}
if aws lambda get-function --function-name "$NAME" --region "$REGION" >/dev/null 2>&1; then
  aws lambda update-function-code --function-name "$NAME" --image-uri "$REPO:latest" --region "$REGION" >/dev/null
else
  aws lambda create-function --function-name "$NAME" --region "$REGION" \
    --package-type Image --code ImageUri="$REPO:latest" --architectures arm64 \
    --role "$ROLE_ARN" --memory-size 3008 --timeout 300 --ephemeral-storage Size=4096 \
    --environment "Variables={COMPILER_TOKEN=$TOKEN}" >/dev/null
  aws lambda wait function-active-v2 --function-name "$NAME" --region "$REGION"
  aws lambda create-function-url-config --function-name "$NAME" --region "$REGION" --auth-type NONE \
    --cors 'AllowOrigins=["*"],AllowMethods=["GET","POST"],AllowHeaders=["content-type","x-compiler-token"],MaxAge=3600' >/dev/null
  aws lambda add-permission --function-name "$NAME" --region "$REGION" --statement-id public-url \
    --action lambda:InvokeFunctionUrl --principal "*" --function-url-auth-type NONE >/dev/null
  aws lambda add-permission --function-name "$NAME" --region "$REGION" --statement-id public-url-invoke \
    --action lambda:InvokeFunction --principal "*" --invoked-via-function-url >/dev/null 2>&1 || true
fi
aws lambda wait function-updated-v2 --function-name "$NAME" --region "$REGION"
URL=$(aws lambda get-function-url-config --function-name "$NAME" --region "$REGION" --query FunctionUrl --output text)

# 4. Point the local server at it.
touch "$ROOT/.env"
grep -v -e '^COMPILER_URL=' -e '^COMPILER_TOKEN=' "$ROOT/.env" > "$ROOT/.env.tmp" || true
printf 'COMPILER_URL=%s\nCOMPILER_TOKEN=%s\n' "${URL%/}" "$TOKEN" >> "$ROOT/.env.tmp"
mv "$ROOT/.env.tmp" "$ROOT/.env"
echo "Deployed $NAME: ${URL%/}  (URL and token saved to .env)"
