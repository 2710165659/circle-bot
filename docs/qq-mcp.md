# QQ MCP 模型侧报文

## `tools`

```json
[
  {
    "type": "function",
    "function": {
      "name": "qq_send",
      "description": "向当前会话发送消息，可引用一条消息。群聊中可在 text 正文的任意位置插入 <qqbot-at-user id=\"群成员的 member_openid\" /> 来 @ 该成员，可插入多个标签。使用输入消息或 qq_history 的 member_openid（发送者）或 mentions（被提及成员）中的实际值。",
      "parameters": {
        "type": "object",
        "properties": {
          "text": {
            "type": "string",
            "minLength": 1,
            "description": "消息正文，支持 Markdown"
          },
          "reference": {
            "description": "要引用的那一条消息的 ref，从输入消息或历史查询取得",
            "type": "string",
            "pattern": "^m_[0-9a-f-]{36}$"
          }
        },
        "required": [
          "text"
        ],
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "additionalProperties": false
      }
    }
  },
  {
    "type": "function",
    "function": {
      "name": "qq_send_image",
      "description": "向当前会话发送图片，可引用一条消息。",
      "parameters": {
        "type": "object",
        "properties": {
          "source": {
            "type": "string",
            "minLength": 1,
            "description": "本地路径或 HTTP(S) 下载地址"
          },
          "reference": {
            "description": "要引用的那一条消息的 ref，从输入消息或历史查询取得",
            "type": "string",
            "pattern": "^m_[0-9a-f-]{36}$"
          }
        },
        "required": [
          "source"
        ],
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "additionalProperties": false
      }
    }
  },
  {
    "type": "function",
    "function": {
      "name": "qq_send_file",
      "description": "向当前会话发送文件，可引用一条消息。",
      "parameters": {
        "type": "object",
        "properties": {
          "source": {
            "type": "string",
            "minLength": 1,
            "description": "本地路径或 HTTP(S) 下载地址"
          },
          "reference": {
            "description": "要引用的那一条消息的 ref，从输入消息或历史查询取得",
            "type": "string",
            "pattern": "^m_[0-9a-f-]{36}$"
          }
        },
        "required": [
          "source"
        ],
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "additionalProperties": false
      }
    }
  },
  {
    "type": "function",
    "function": {
      "name": "qq_schedule_send",
      "description": "为当前会话安排一条定时消息。",
      "parameters": {
        "type": "object",
        "properties": {
          "send_at": {
            "type": "string",
            "format": "date-time",
            "pattern": "^(?:(?:\\d\\d[2468][048]|\\d\\d[13579][26]|\\d\\d0[48]|[02468][048]00|[13579][26]00)-02-29|\\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\\d|30)|(?:02)-(?:0[1-9]|1\\d|2[0-8])))T(?:(?:[01]\\d|2[0-3]):[0-5]\\d:[0-5]\\d(?:\\.\\d+)?(?:Z|([+-](?:[01]\\d|2[0-3]):[0-5]\\d)))$",
            "description": "带时区的 ISO 8601 时间，例如 2026-12-02T18:30:00+08:00"
          },
          "message": {
            "oneOf": [
              {
                "type": "object",
                "properties": {
                  "type": {
                    "type": "string",
                    "const": "text"
                  },
                  "text": {
                    "type": "string",
                    "minLength": 1
                  }
                },
                "required": [
                  "type",
                  "text"
                ],
                "additionalProperties": false
              },
              {
                "type": "object",
                "properties": {
                  "type": {
                    "type": "string",
                    "const": "image"
                  },
                  "source": {
                    "type": "string",
                    "minLength": 1
                  }
                },
                "required": [
                  "type",
                  "source"
                ],
                "additionalProperties": false
              },
              {
                "type": "object",
                "properties": {
                  "type": {
                    "type": "string",
                    "const": "file"
                  },
                  "source": {
                    "type": "string",
                    "minLength": 1
                  }
                },
                "required": [
                  "type",
                  "source"
                ],
                "additionalProperties": false
              }
            ],
            "description": "文本、图片或文件，source 为本地路径或 HTTP(S) 下载地址"
          }
        },
        "required": [
          "send_at",
          "message"
        ],
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "additionalProperties": false
      }
    }
  },
  {
    "type": "function",
    "function": {
      "name": "qq_schedule_list",
      "description": "查询当前会话待发送的定时消息。",
      "parameters": {
        "type": "object",
        "properties": {
          "limit": {
            "description": "默认 20",
            "type": "integer",
            "minimum": 1,
            "maximum": 100
          },
          "after": {
            "description": "上一页返回的 next",
            "type": "string"
          }
        },
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "additionalProperties": false
      }
    }
  },
  {
    "type": "function",
    "function": {
      "name": "qq_schedule_cancel",
      "description": "取消当前会话的一条待发送定时消息。",
      "parameters": {
        "type": "object",
        "properties": {
          "ref": {
            "type": "string",
            "description": "待取消的定时任务 ref"
          }
        },
        "required": [
          "ref"
        ],
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "additionalProperties": false
      }
    }
  },
  {
    "type": "function",
    "function": {
      "name": "qq_history",
      "description": "查询当前会话历史，支持筛选与分页。",
      "parameters": {
        "type": "object",
        "properties": {
          "query": {
            "description": "正文关键词",
            "type": "string",
            "maxLength": 500
          },
          "start": {
            "type": "string",
            "format": "date-time",
            "pattern": "^(?:(?:\\d\\d[2468][048]|\\d\\d[13579][26]|\\d\\d0[48]|[02468][048]00|[13579][26]00)-02-29|\\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\\d|30)|(?:02)-(?:0[1-9]|1\\d|2[0-8])))T(?:(?:[01]\\d|2[0-3]):[0-5]\\d:[0-5]\\d(?:\\.\\d+)?(?:Z|([+-](?:[01]\\d|2[0-3]):[0-5]\\d)))$",
            "description": "带时区的 ISO 8601 时间，例如 2026-12-02T18:30:00+08:00"
          },
          "end": {
            "type": "string",
            "format": "date-time",
            "pattern": "^(?:(?:\\d\\d[2468][048]|\\d\\d[13579][26]|\\d\\d0[48]|[02468][048]00|[13579][26]00)-02-29|\\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\\d|30)|(?:02)-(?:0[1-9]|1\\d|2[0-8])))T(?:(?:[01]\\d|2[0-3]):[0-5]\\d:[0-5]\\d(?:\\.\\d+)?(?:Z|([+-](?:[01]\\d|2[0-3]):[0-5]\\d)))$",
            "description": "带时区的 ISO 8601 时间，例如 2026-12-02T18:30:00+08:00"
          },
          "direction": {
            "type": "string",
            "enum": [
              "received",
              "sent"
            ]
          },
          "limit": {
            "type": "integer",
            "minimum": 1,
            "maximum": 100
          },
          "before": {
            "description": "上一页返回的 next",
            "type": "string"
          },
          "attachments": {
            "type": "boolean"
          }
        },
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "additionalProperties": false
      }
    }
  },
  {
    "type": "function",
    "function": {
      "name": "qq_view_image",
      "description": "查看当前会话中指定消息或其引用里的图片内容。可先用 qq_history 查找图片消息。",
      "parameters": {
        "type": "object",
        "properties": {
          "ref": {
            "description": "输入消息或 qq_history 返回的消息 ref",
            "type": "string",
            "pattern": "^m_[0-9a-f-]{36}$"
          },
          "index": {
            "description": "第几张图片，从 1 开始，默认 1，仅对图片计数",
            "type": "integer",
            "minimum": 1
          },
          "quoted": {
            "description": "为 true 时查看这条消息所引用的图片",
            "type": "boolean"
          }
        },
        "required": ["ref"],
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "additionalProperties": false
      }
    }
  }
]
```

## 调用消息

群聊中的 `qq_send` 调用可以把 `<qqbot-at-user id="群成员的 member_openid" />` 插入 `text` 的任意位置，同一条消息可以 @ 多名成员。成员 ID 来自群消息输入或 `qq_history` 返回的 `member_openid`（发送者）和 `mentions[].member_openid`（被提及成员）。[QQ 官方文本交互文档](https://bot.q.qq.com/wiki/develop/api-v2/server-inter/message/trans/text-chain.html)

```json
{
  "role": "assistant",
  "content": null,
  "tool_calls": [
    {
      "id": "call_1",
      "type": "function",
      "function": {
        "name": "qq_send",
        "arguments": "{\"text\":\"辛苦 <qqbot-at-user id=\\\"11111111111111111111111111111111\\\" /> 看一下，再请 <qqbot-at-user id=\\\"22222222222222222222222222222222\\\" /> 确认。\",\"reference\":\"m_cc4f4209-b7cc-4f50-92cf-a5f804cd22f4\"}"
      }
    },
    {
      "id": "call_2",
      "type": "function",
      "function": {
        "name": "qq_send_image",
        "arguments": "{\"source\":\"https://example.com/image.png\"}"
      }
    },
    {
      "id": "call_3",
      "type": "function",
      "function": {
        "name": "qq_send_file",
        "arguments": "{\"source\":\"https://example.com/report.zip\"}"
      }
    },
    {
      "id": "call_4",
      "type": "function",
      "function": {
        "name": "qq_schedule_send",
        "arguments": "{\"send_at\":\"2099-12-02T18:30:00+08:00\",\"message\":{\"type\":\"image\",\"source\":\"https://example.com/image.png\"}}"
      }
    },
    {
      "id": "call_5",
      "type": "function",
      "function": {
        "name": "qq_schedule_list",
        "arguments": "{\"limit\":20}"
      }
    },
    {
      "id": "call_6",
      "type": "function",
      "function": {
        "name": "qq_schedule_cancel",
        "arguments": "{\"ref\":\"s_6232bad0-e3d6-4be6-9d94-e0b1f376310b\"}"
      }
    },
    {
      "id": "call_7",
      "type": "function",
      "function": {
        "name": "qq_history",
        "arguments": "{\"direction\":\"received\",\"limit\":1}"
      }
    },
    {
      "id": "call_8",
      "type": "function",
      "function": {
        "name": "qq_send",
        "arguments": "{\"text\":\"引用测试\",\"reference\":\"m_00000000-0000-0000-0000-000000000000\"}"
      }
    }
  ]
}
```

## 返回消息

```json
[
  {
    "role": "tool",
    "content": "{\"ok\":true,\"ref\":\"m_781ae4f0-9b44-4039-81a5-207cc1db28aa\"}",
    "tool_call_id": "call_1"
  },
  {
    "role": "tool",
    "content": "{\"ok\":true,\"ref\":\"m_95deb687-0173-4bcf-b41b-41acb1b04114\"}",
    "tool_call_id": "call_2"
  },
  {
    "role": "tool",
    "content": "{\"ok\":true,\"ref\":\"m_9bf38339-6522-4453-a491-f5c01bbfb9d4\"}",
    "tool_call_id": "call_3"
  },
  {
    "role": "tool",
    "content": "{\"ok\":true,\"ref\":\"s_d2dab486-53ff-4164-b5c4-9d66f86023c2\",\"send_at\":\"2099-12-02T10:30:00.000Z\"}",
    "tool_call_id": "call_4"
  },
  {
    "role": "tool",
    "content": "{\"tasks\":[{\"ref\":\"s_6232bad0-e3d6-4be6-9d94-e0b1f376310b\",\"send_at\":\"2099-12-02T10:30:00.000Z\",\"message\":{\"type\":\"text\",\"text\":\"预先安排的任务\"}},{\"ref\":\"s_d2dab486-53ff-4164-b5c4-9d66f86023c2\",\"send_at\":\"2099-12-02T10:30:00.000Z\",\"message\":{\"type\":\"image\",\"source\":\"https://example.com/image.png\"}}]}",
    "tool_call_id": "call_5"
  },
  {
    "role": "tool",
    "content": "{\"ok\":true}",
    "tool_call_id": "call_6"
  },
  {
    "role": "tool",
    "content": "{\"messages\":[{\"ref\":\"m_cc4f4209-b7cc-4f50-92cf-a5f804cd22f4\",\"time\":\"2026-12-02T12:00:00+08:00\",\"name\":\"小明\",\"direction\":\"received\",\"member_openid\":\"11111111111111111111111111111111\",\"text\":\"部署完成，请 <@22222222222222222222222222222222> 确认。\",\"mentions\":[{\"member_openid\":\"22222222222222222222222222222222\",\"name\":\"小红\"}],\"files\":[{\"name\":\"result.png\",\"type\":\"image/png\",\"url\":\"https://example.com/result.png\"}]}],\"next\":\"m_cc4f4209-b7cc-4f50-92cf-a5f804cd22f4\"}",
    "tool_call_id": "call_7"
  },
  {
    "role": "tool",
    "content": "消息引用不存在或不属于当前会话。",
    "tool_call_id": "call_8"
  }
]
```
