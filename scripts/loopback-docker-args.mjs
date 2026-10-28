// Supabase 2.122.0 invokes `docker create -p hostPort:containerPort`.
// An explicit IP avoids runtime-dependent default binding behavior.
export function loopbackDockerArgs(args) {
  const creates = ['create', 'run'].includes(args[0]) ||
    (args[0] === 'container' && ['create', 'run'].includes(args[1]));
  if (!creates) return args;
  function bind(value) {
    if (/^\d+:\d+(\/(tcp|udp))?$/.test(value)) return `127.0.0.1:${value}`;
    if (/^127\.0\.0\.1:\d+:\d+(\/(tcp|udp))?$/.test(value)) return value;
    throw new Error('Refusing a non-loopback or unsupported Docker port mapping.');
  }
  const result = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (/^(-P|--publish-all)(=|$)/.test(arg)) throw new Error('Automatic port publishing is forbidden.');
    if (['--network=host', '--net=host'].includes(arg) || (['--network', '--net'].includes(arg) && args[i + 1] === 'host')) throw new Error('Host networking is forbidden.');
    if (arg === '-p' || arg === '--publish') result.push(arg, bind(args[++i] ?? ''));
    else if (arg.startsWith('--publish=')) result.push(`--publish=${bind(arg.slice(10))}`);
    else if (arg.startsWith('-p') && arg.length > 2) result.push(`-p${bind(arg.slice(2))}`);
    else result.push(arg);
  }
  return result;
}
