const base="https://www.courtlistener.com/api/rest/v4/search/";
const headers={Authorization:"Token "+process.env.COURTLISTENER_API_TOKEN};
for(const court of ["wash","washctapp"]){for(const qs of ["type=o&court="+court+"&filed_after=2013-02-22","type=o&court="+court]){const r=await fetch(base+"?"+qs,{headers});let j={};try{j=await r.json()}catch{};console.log(JSON.stringify({court,qs,status:r.status,count:j.count,keys:Object.keys(j).slice(0,8),detail:j.detail}));}}
