<?php
declare(strict_types=1);
// Isolated fake DB, genuine PHP sessions/endpoints. Never loads project credentials.
$root=dirname(__DIR__);
$tmp=sys_get_temp_dir().'/exp-preview-http-'.bin2hex(random_bytes(6));
foreach (['api','config','includes'] as $dir) mkdir($tmp.'/'.$dir,0700,true);
foreach (['expwebpreview_start.php','expwebpreview_verify.php'] as $file) copy($root.'/api/'.$file,$tmp.'/api/'.$file);
copy($root.'/includes/expwebpreview.php',$tmp.'/includes/expwebpreview.php');
file_put_contents($tmp.'/config/database.php', <<<'PHP'
<?php
class FixtureStatement {
 public string $sql;
 public array $params=[];
 public function __construct($sql){$this->sql=$sql;}
 public function execute($params){$this->params=$params;return true;}
 public function fetchColumn(){
  if (str_contains($this->sql,'c.subdomain')) return 'fixture';
  return ($_SESSION['tenant_admin_id']??'')==='admin' ? 'admin' : false;
 }
}
class FixtureDB { public function prepare($sql){return new FixtureStatement($sql);} }
function getDBConnection(){return new FixtureDB();}
PHP
);
file_put_contents($tmp.'/session.php', <<<'PHP'
<?php
session_start();
if(isset($_GET['logout'])) $_SESSION=[];
elseif(isset($_GET['switch'])) $_SESSION['company_id']='other-company';
else $_SESSION=['tenant_admin_id'=>'admin','company_id'=>'company','entity_form_csrf'=>'fixture-csrf'];
echo 'ok';
PHP
);
$listener=stream_socket_server('tcp://127.0.0.1:0',$errno,$errstr);
$port=(int)substr(strrchr(stream_socket_get_name($listener,false),':'),1);fclose($listener);
$proc=proc_open([PHP_BINARY,'-S','127.0.0.1:'.$port,'-t',$tmp],
    [0=>['pipe','r'],1=>['file',$tmp.'/server.log','a'],2=>['file',$tmp.'/server.log','a']],$pipes);
fclose($pipes[0]);$base='http://127.0.0.1:'.$port;$cookie='';$checks=0;
$request=function(string $route,?array $body=null,bool $auth=true,?string $origin=null) use ($base,&$cookie): array {
    $headers='Content-Type: application/json'."\r\n";
    if($auth && $cookie) $headers.='Cookie: '.$cookie."\r\n";
    if($origin!==null)$headers.='Origin: '.$origin."\r\n";
    $raw=file_get_contents($base.$route,false,stream_context_create(['http'=>[
        'method'=>$body===null?'GET':'POST','header'=>$headers,'content'=>$body===null?'':json_encode($body),
        'ignore_errors'=>true,'timeout'=>5,
    ]]));
    if($auth)foreach($http_response_header as $h)if(preg_match('/^Set-Cookie: ([^;]+)/i',$h,$m))$cookie=$m[1];
    return [(int)explode(' ',$http_response_header[0])[1],json_decode($raw,true),$raw];
};
$assert=function(bool $ok,string $message)use(&$checks){if(!$ok)throw new RuntimeException($message);$checks++;};
try {
    for($i=0;$i<80;$i++){if(@file_get_contents($base.'/session.php')!==false)break;usleep(50000);}
    $request('/session.php');
    [$status]=$request('/api/expwebpreview_start.php',['csrf'=>'fixture-csrf'],false,$base);
    $assert($status===401,'anonymous start denied');
    [$status]=$request('/api/expwebpreview_start.php',['csrf'=>'bad'],true,$base);
    $assert($status===403,'CSRF denied');
    [$status]=$request('/api/expwebpreview_start.php',['csrf'=>'fixture-csrf'],true,'https://evil.test');
    $assert($status===403,'wrong origin denied (status '.$status.')');
    [$status,$result]=$request('/api/expwebpreview_start.php',['csrf'=>'fixture-csrf'],true,$base);
    $assert($status===200 && $result['success'],'authorized start works');
    $assert($result['entry']==='https://fixture.salesman.no/__expwebpreview/entry.php','only dedicated entry used');
    $token=$result['token'];$origin=$result['origin'];
    [$status,$verified]=$request('/api/expwebpreview_verify.php',['token'=>$token,'origin'=>$origin],false);
    $assert($status===200 && $verified['preview']['company_id']==='company','server verification succeeds');
    $assert(!isset($verified['preview']['session_id'])&&!isset($verified['preview']['admin_id']),'session/admin identifiers not disclosed');
    [$status]=$request('/api/expwebpreview_verify.php',['token'=>$token,'origin'=>'https://other.salesman.no'],false);
    $assert($status===403,'grant bound to customer origin');
    [$status]=$request('/api/expwebpreview_verify.php',['token'=>str_repeat('0',64),'origin'=>$origin],false);
    $assert($status===403,'fake token denied');
    [$status,$second]=$request('/api/expwebpreview_start.php',['csrf'=>'fixture-csrf'],true,$base);
    $assert($status===200,'reconnect succeeds');
    [$status]=$request('/api/expwebpreview_verify.php',['token'=>$token,'origin'=>$origin],false);
    $assert($status===403,'reconnect revokes previous grant');
    $request('/session.php?switch=1');
    [$status]=$request('/api/expwebpreview_verify.php',['token'=>$second['token'],'origin'=>$origin],false);
    $assert($status===403,'company switch revokes preview');
    $request('/session.php');
    [, $third]=$request('/api/expwebpreview_start.php',['csrf'=>'fixture-csrf'],true,$base);
    $request('/session.php?logout=1');
    [$status]=$request('/api/expwebpreview_verify.php',['token'=>$third['token'],'origin'=>$origin],false);
    $assert($status===403,'logout revokes preview');
    echo "Expwebpreview isolated HTTP passed ($checks checks).\n";
} finally {
    proc_terminate($proc);proc_close($proc);
}
