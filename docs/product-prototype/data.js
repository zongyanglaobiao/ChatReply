/* Synthetic review fixtures. No network requests or persistent user data. */
window.prototypeData = {
  conversations: [
    {id:'c1',profileId:'p1',name:'周末的安排',person:'林晓',relation:'朋友',status:'active',time:'14:32',summary:'这周六要不要一起去看展？看完可以找个地方吃饭。'},
    {id:'c2',profileId:'p2',name:'设计项目沟通',person:'陈舟',relation:'工作伙伴',status:'active',time:'11:08',summary:'第一版设计能提前到周三吗？客户想先看一下方向。'},
    {id:'c3',profileId:'p3',name:'家人的日常',person:'家人',relation:'家人',status:'active',time:'昨天',summary:'最近工作忙吗？记得好好吃饭。'},
    {id:'c4',profileId:'p4',name:'读书小组',person:'读书伙伴',relation:'朋友',status:'active',time:'周五',summary:'下个月一起读哪本书？'},
    {id:'c5',profileId:'p5',name:'设计项目沟通',person:'陈舟',relation:'工作伙伴',status:'archived',time:'11月10日',summary:'上一阶段的交付已经确认。'},
    {id:'c6',profileId:'p6',name:'一次旅行的计划',person:'林晓',relation:'朋友',status:'trashed',time:'11月21日',remaining:5,summary:'旅行结束，资料还在。'}
  ],
  memories:[
    {id:'m1',conversationId:'c1',category:'兴趣偏好',text:'喜欢摄影和当代艺术，周末会去看展。',status:'active',kind:'明确事实',source:'周末聊天.txt · 第 12 条',evidence:'我最近在看摄影展，周末有空就会去。',important:false,locked:false,version:2},
    {id:'m2',conversationId:'c1',category:'沟通偏好',text:'确定安排时，倾向先给出具体时间和地点。',status:'active',kind:'已确认',source:'用户手动确认 · 11月20日',evidence:'我们直接定周六下午两点，在美术馆门口见吧。',important:true,locked:true,version:1},
    {id:'m3',conversationId:'c1',category:'关系事件',text:'对方可能希望增加线下见面的频率。',status:'pending',kind:'AI 推断',source:'周末聊天.txt · 第 18 条',evidence:'好久没见面了，这次一定要约上。',important:true,locked:false,version:1},
    {id:'m4',conversationId:'c1',category:'时间安排',text:'周六下午有空。',proposed:'周六下午需要加班，改为周日。',status:'conflicted',kind:'存在冲突',source:'增量聊天.txt · 第 3 条',evidence:'这周六临时要加班，周日怎么样？',important:false,locked:false,version:2},
    {id:'m5',conversationId:'c2',category:'禁忌信息',text:'不希望在群聊中讨论私人关系。',status:'active',kind:'已确认',source:'来源已删除',evidence:null,important:true,locked:true,version:3}
  ],
  files:[
    {id:'f1',conversationId:'c1',name:'周末聊天.txt',type:'TXT',size:'18 KB',status:'ready',purpose:'聊天记录',count:24},
    {id:'f2',conversationId:'c1',name:'沟通偏好.md',type:'MD',size:'4 KB',status:'ready',purpose:'会话上下文',count:8},
    {id:'f3',conversationId:'c1',name:'聊天截图.png',type:'PNG',size:'1.2 MB',status:'failed',purpose:'聊天记录',error:'未配置可用视觉模型，且图片外发已关闭。可手动粘贴文字。'},
    {id:'f4',conversationId:'c1',name:'活动资料.pdf',type:'PDF',size:'2.4 MB',status:'parsing',purpose:'补充上下文'},
    {id:'f5',conversationId:'c1',name:'公开活动网页',type:'LINK',size:'—',status:'failed',purpose:'补充上下文',error:'页面需要登录。请手动粘贴可访问的内容。'}
  ],
  selfSources:[
    {id:'sf1',name:'我的表达样例.md',type:'MD',size:'6 KB',status:'ready',purpose:'我的画像',aiAnalyzed:true,count:12},
    {id:'sf2',name:'写作偏好访谈',type:'TEXT',size:'—',status:'ready',purpose:'我的画像',aiAnalyzed:true,count:5}
  ],
  profiles:[
    {id:'p1',conversationId:'c1',name:'林晓',relation:'朋友',version:3,dimensions:[['基本信息','从事视觉设计，常住杭州。'],['兴趣爱好','摄影、当代艺术、独立书店。'],['表达习惯','短句为主，会用提问延续对话。'],['沟通偏好','喜欢具体安排，避免反复确认。'],['关系信息','朋友；通过读书活动认识。'],['禁忌信息','不在群聊中讨论私人关系。']]},
    {id:'p2',conversationId:'c2',name:'陈舟',relation:'工作伙伴',version:2,dimensions:[['基本信息','项目合作方，负责客户沟通。'],['沟通偏好','希望结论在前，明确交付时间。'],['关系信息','工作伙伴。']]},
    {id:'p3',conversationId:'c3',name:'家人',relation:'家人',version:1,dimensions:[['沟通偏好','关心近况，表达直接。']]},
    {id:'p4',conversationId:'c4',name:'读书伙伴',relation:'朋友',version:1,dimensions:[['兴趣爱好','非虚构写作和文学。']]},
    {id:'p5',conversationId:'c5',name:'陈舟',relation:'工作伙伴',version:1,dimensions:[['沟通偏好','上一阶段强调交付确认。']]},
    {id:'p6',conversationId:'c6',name:'林晓',relation:'朋友',version:1,dimensions:[['沟通偏好','旅行安排倾向提前确认。']]}
  ],
  selfDimensions:[['表达习惯','表达直接但友好，倾向短句，不使用过多表情。'],['沟通风格','自然、真诚，有边界感。'],['语言习惯','中文，避免正式书面措辞。'],['沟通偏好','先回应对方，再给出自己的安排。'],['禁忌表达','不替自己承诺未经确认的时间和计划。']],
  models:[
    {id:'system',name:'系统默认 · 通用模型',provider:'系统兼容服务',key:'chat-standard-demo',scope:'系统',window:32768,vision:false},
    {id:'personal',name:'个人 · 通用模型',provider:'个人兼容服务',key:'chat-personal-demo',scope:'个人',window:32768,vision:true},
    {id:'local',name:'本地 · 文本模型',provider:'本地服务',key:'local-text-demo',scope:'系统',window:8192,vision:false}
  ],
  prompts:[
    {id:'t1',name:'自然回应',feature:'智能回复',scope:'系统',version:3,body:'根据已确认的画像和上下文，围绕 {reply_style} 风格生成三条不同表达。\n对方消息：{target_message}\n我的意图：{user_intent}\n用户画像：{user_profile}\n对象画像：{object_profile}\n约束：{generation_constraints}'},
    {id:'t2',name:'工作沟通',feature:'智能回复',scope:'个人',version:2,body:'用简洁、清晰的表达回应工作消息。\n消息：{target_message}\n意图：{user_intent}\n补充：{additional_context}'},
    {id:'t3',name:'上下文摘要',feature:'摘要压缩',scope:'系统',version:1,body:'保留时间、明确事实和待解决问题，并标记来源。\n历史：{conversation_history}\n已有摘要：{conversation_summary}'}
  ],
  calls:[
    {id:'a1',feature:'智能回复',time:'14:32:08',status:'succeeded',model:'chat-standard-demo',tokens:2846,output:186,duration:'2.8 s',template:'自然回应 v3',attempts:1},
    {id:'a2',feature:'记忆提取',time:'14:20:16',status:'succeeded',model:'chat-standard-demo',tokens:1640,output:128,duration:'1.9 s',template:'记忆提取 v1',attempts:1},
    {id:'a3',feature:'普通对话',time:'11:08:45',status:'interrupted',model:'local-text-demo',tokens:null,output:null,duration:'30.0 s',template:'普通对话 v1',attempts:1},
    {id:'a4',feature:'智能回复',time:'昨天 16:40',status:'succeeded',model:'chat-personal-demo',tokens:3102,output:204,duration:'8.6 s',template:'工作沟通 v2',attempts:3},
    {id:'a5',feature:'摘要压缩',time:'11月12日',status:'succeeded',model:'chat-standard-demo',tokens:7800,output:980,duration:'6.4 s',template:'上下文摘要 v1',attempts:1,expired:true}
  ],
  messages:[
    {id:'msg1',conversationId:'c1',speaker:'counterpart',channel:'external_history',text:'我最近在看摄影展，周末有空就会去。',time:'11月20日 18:42'},
    {id:'msg2',conversationId:'c1',speaker:'self',channel:'external_history',text:'我也想去看看，下次一起？',time:'11月20日 18:45'},
    {id:'msg3',conversationId:'c1',speaker:'counterpart',channel:'external_history',text:'这周六要不要一起去看展？看完可以找个地方吃饭。',time:'今天 14:28'},
    {id:'msg4',conversationId:'c1',speaker:'self',channel:'assistant_chat',text:'我想答应邀请，但周六的工作安排还没有确定。',time:'今天 14:30'},
    {id:'msg5',conversationId:'c1',speaker:'assistant',channel:'assistant_chat',text:'可以先表达想去的意愿，再说明需要确认时间。这样能回应邀请，也不会提前做出无法确定的承诺。',time:'今天 14:30'}
  ]
};
