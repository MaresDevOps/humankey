import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DeleteCommand, DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { SNSClient, PublishCommand } from "@aws-sdk/client-sns";

export const TABLE = process.env.TABLE_NAME;
export const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } });
const sns = new SNSClient({});

export const json = (statusCode, body) => ({ statusCode, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
export const norm = (addr) => String(addr || "").toLowerCase();
export const now = () => Date.now();
export const id = () => crypto.randomUUID();

export async function get(pk, sk) {
  const { Item } = await ddb.send(new GetCommand({ TableName: TABLE, Key: { pk, sk } }));
  return Item;
}

export async function put(item, condition) {
  await ddb.send(new PutCommand({ TableName: TABLE, Item: item, ...(condition ? { ConditionExpression: condition } : {}) }));
  return item;
}

export async function query(pk, prefix, { newestFirst = false, limit } = {}) {
  const { Items = [] } = await ddb.send(new QueryCommand({
    TableName: TABLE,
    KeyConditionExpression: "pk = :pk AND begins_with(sk, :p)",
    ExpressionAttributeValues: { ":pk": pk, ":p": prefix },
    ScanIndexForward: !newestFirst,
    ...(limit ? { Limit: limit } : {}),
  }));
  return Items;
}

export async function update(pk, sk, set, { condition, values = {}, names } = {}) {
  const keys = Object.keys(set);
  const { Attributes } = await ddb.send(new UpdateCommand({
    TableName: TABLE,
    Key: { pk, sk },
    UpdateExpression: "SET " + keys.map((k) => `#${k} = :${k}`).join(", "),
    ExpressionAttributeNames: { ...Object.fromEntries(keys.map((k) => [`#${k}`, k])), ...names },
    ExpressionAttributeValues: { ...Object.fromEntries(keys.map((k) => [`:${k}`, set[k]])), ...values },
    ...(condition ? { ConditionExpression: condition } : {}),
    ReturnValues: "ALL_NEW",
  }));
  return Attributes;
}

export async function useNonce(nonce) {
  try {
    await put({ pk: `NONCE#${nonce}`, sk: "USED", at: now() }, "attribute_not_exists(pk)");
    return true;
  } catch (e) {
    if (e.name === "ConditionalCheckFailedException") return false;
    throw e;
  }
}

export const userPk = (addr) => `USER#${norm(addr)}`;
export async function remove(pk, sk) {
  await ddb.send(new DeleteCommand({ TableName: TABLE, Key: { pk, sk } }));
}

export const getUser = (addr) => get(userPk(addr), "PROFILE");

export async function log(owner, entry) {
  const at = now();
  return put({ pk: userPk(owner), sk: `LOG#${new Date(at).toISOString()}#${id().slice(0, 8)}`, at, ...entry });
}

export async function alert(subject, message) {
  if (!process.env.TOPIC_ARN) return;
  try {
    await sns.send(new PublishCommand({ TopicArn: process.env.TOPIC_ARN, Subject: subject.slice(0, 99), Message: message }));
  } catch (e) {
    console.error("SNS", e.message);
  }
}

export async function addTo(pk, sk, field, delta, { condition, values = {} } = {}) {
  const { Attributes } = await ddb.send(new UpdateCommand({
    TableName: TABLE,
    Key: { pk, sk },
    UpdateExpression: "SET #f = if_not_exists(#f, :zero) + :d",
    ExpressionAttributeNames: { "#f": field },
    ExpressionAttributeValues: { ":d": delta, ":zero": 0, ...values },
    ...(condition ? { ConditionExpression: condition } : {}),
    ReturnValues: "ALL_NEW",
  }));
  return Attributes;
}
