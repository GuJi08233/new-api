# IO.NET 部署重命名

管理员调用 [`PUT /api/deployments/:id/name`](../router/api-router.go)，请求体形如 `{"name":"training-cluster"}`。[控制器](../controller/deployment.go)去掉名称两端的空白，检查名称是否可用，再调用企业客户端。

客户端将名称编码为 [`cluster_name`](../pkg/ionet/types.go)，向[企业 API 基础地址](../pkg/ionet/client.go)下的 [`PUT /clusters/{id}/update-name`](../pkg/ionet/deployment.go) 发送请求。成功时，网关响应的 `data` 包含 `id`、`name` 以及上游的 `status`、`message`。

## 历史上游样例

下面记录的是旧地址和上游响应。当前企业客户端默认使用 `/enterprise/v1/io-cloud/caas` 前缀。

```text
Request URL
https://api.io.solutions/v1/io-cloud/clusters/654fc0a9-0d4a-4db4-9b95-3f56189348a2/update-name
Request Method
PUT

{"status":"succeeded","message":"Cluster name updated successfully"}
```
