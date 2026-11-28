import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";

const plugins = [remarkGfm];
const components = {
  a: ({ node, ...props }) => <a {...props} target="_blank" rel="noreferrer" />,
};

export default function ModelMarkdown({ children }) {
  return (
    <div className="markdown">
      <Markdown skipHtml remarkPlugins={plugins} components={components}>
        {children}
      </Markdown>
    </div>
  );
}
