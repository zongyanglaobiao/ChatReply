import type { Metadata } from 'next';
import './globals.css';
import './management.css';
export const metadata:Metadata={title:'ChatReply · 智能沟通',description:'理解消息，生成适合你的回复建议'};
export default function Layout({children}:{children:React.ReactNode}){
 return <html lang="zh-CN"><body>{children}</body></html>;
}
